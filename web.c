/* Remote control: the view in view/ and a WebSocket, on 127.0.0.1 only.
 * `tailscale serve` puts HTTPS in front of it. No GTK here, so it can be tested alone. */
#define _GNU_SOURCE
#include "web.h"
#include <errno.h>
#include <fcntl.h>
#include <json-glib/json-glib.h>
#include <libsoup/soup.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define MAX_MESSAGE (4u * 1024u * 1024u)
#define TOKEN_LENGTH 24
#define SYLLABLES 5
#define OWN_PASSWORD_MIN 8
#define MAX_FAILURES 5
#define LOCKOUT (60 * G_USEC_PER_SEC)
#define MAX_LOGIN_BODY 4096
#define MAX_SESSIONS 64
#define SESSION_TTL (30LL * 24 * 60 * 60 * G_USEC_PER_SEC)

static const char *const ALLOWED[] = {
    "ready", "select", "prompt", "stop", "approvalDecision", "dismissQuestion", "dismissRecovery", "resumeQueue", "setModel", "provider", "newChat", "renameChat",
    "sessionList", "sessionOpen", "planMode", "unqueue", "editQueued", "compact", "fork", "switchFork", "listModels",
    "files", "mentionFiles", "commands", "quickSuggestions", "gitStatus", "dictSearch", "addRef", "deleteRef", NULL};

/* The view sends these by itself, so refusing them is not news. */
static const char *const QUIET[] = {"uiPrefs", "focus", "vimMode", "vimKey", "terminalResize", "remote", "hidePreview", "chatView", "fold", "moveChat", NULL};

static const char LOGIN_PAGE[] =
    "<!doctype html><meta charset=utf-8><meta name=color-scheme content='light dark'>"
    "<meta name=viewport content='width=device-width,initial-scale=1,viewport-fit=cover'>"
    "<meta name=apple-mobile-web-app-capable content=yes>"
    "<meta name=apple-mobile-web-app-status-bar-style content=black-translucent>"
    "<link rel=manifest href=/manifest.webmanifest><link rel=apple-touch-icon href=/icon-180.png>"
    "<title>Vell</title><style>"
    ":root{color-scheme:light dark;--bg:#000;--card:#111;--fg:#f5f5f5;--muted:#a8a8a8;--line:rgb(255 255 255 / 12%)}"
    "@media(prefers-color-scheme:light){:root{--bg:#fcfcfc;--card:#fff;--fg:#18181b;--muted:#5c5c65;--line:rgb(0 0 0 / 12%)}}"
    "*{box-sizing:border-box}body{background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;"
    "display:grid;place-content:center;min-height:100dvh;margin:0;padding:24px}"
    "form{width:min(92vw,340px);padding:24px;border-radius:14px;background:var(--card);border:1px solid var(--line);display:grid;gap:14px}"
    "h1{margin:0;font-size:20px;letter-spacing:-.02em}p{margin:0;font-size:14px;color:var(--muted)}"
    "input,button{font:inherit;min-height:46px;padding:0 14px;border-radius:10px}"
    "input{border:1px solid var(--line);background:var(--bg);color:var(--fg)}"
    "button{border:0;background:var(--fg);color:var(--bg);font-weight:600;cursor:pointer}"
    "</style><form method=post action=/login><h1>Vell</h1><p>Enter the remote password from Settings.</p>"
    "<input type=password name=\"password\" placeholder=Password autocomplete=current-password required autofocus>"
    "<button>Open</button></form>";

static SoupServer *server;
static char *root, *password;
static GHashTable *sessions;
static GList *clients;
static WebSink deliver_to;
static unsigned failures;
static gint64 locked_until;

static bool random_bytes(unsigned char *bytes, size_t length, GError **error) {
    int fd = open("/dev/urandom", O_RDONLY | O_CLOEXEC);
    bool ok = fd >= 0;
    size_t pos = 0;
    while (ok && pos < length) {
        ssize_t n = read(fd, bytes + pos, length - pos);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) { ok = false; break; }
        pos += (size_t)n;
    }
    if (fd >= 0) close(fd);
    if (!ok) g_set_error_literal(error, G_FILE_ERROR, G_FILE_ERROR_IO, "Cannot read /dev/urandom.");
    return ok;
}

/* 24 characters of a 64-letter alphabet, so every byte maps without bias. Used for session cookies. */
static char *random_token(GError **error) {
    static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    unsigned char bytes[TOKEN_LENGTH];
    if (!random_bytes(bytes, sizeof bytes, error)) return NULL;
    char *token = g_malloc0(TOKEN_LENGTH + 1);
    for (size_t i = 0; i < TOKEN_LENGTH; ++i) token[i] = alphabet[bytes[i] & 63];
    return token;
}

/* Five syllables such as "makotirufa": 30 bits, typed on a phone without switching keyboards. The login
 * allows five tries a minute, so guessing takes centuries. */
static char *random_password(GError **error) {
    static const char consonants[] = "bdfghjkmnprstvwz", vowels[] = "aeiu";
    unsigned char bytes[SYLLABLES];
    if (!random_bytes(bytes, sizeof bytes, error)) return NULL;
    char *password_text = g_malloc0(2 * SYLLABLES + 1);
    for (size_t i = 0; i < SYLLABLES; ++i) {
        password_text[2 * i] = consonants[(bytes[i] >> 2) & 15];
        password_text[2 * i + 1] = vowels[bytes[i] & 3];
    }
    return password_text;
}

/* A password written into the file by hand is kept when it is long enough. */
static char *load_password(const char *state_dir, GError **error) {
    g_autofree char *file = g_build_filename(state_dir, "remote-password", NULL);
    char *value = NULL;
    if (g_file_get_contents(file, &value, NULL, NULL)) {
        g_strchomp(value);
        if (strlen(value) >= OWN_PASSWORD_MIN) return value;
        g_free(value);
    }
    value = random_password(error);
    if (!value) return NULL;
    g_mkdir_with_parents(state_dir, 0700);
    if (!g_file_set_contents_full(file, value, -1, G_FILE_SET_CONTENTS_CONSISTENT, 0600, error)) {
        g_free(value);
        return NULL;
    }
    return value;
}

static bool same_secret(const char *given, const char *wanted) {
    size_t length = strlen(wanted);
    if (strlen(given) != length) return false;
    unsigned char difference = 0;
    for (size_t i = 0; i < length; ++i) difference |= (unsigned char)(given[i] ^ wanted[i]);
    return !difference;
}

static bool signed_in(SoupServerMessage *message) {
    const char *header = soup_message_headers_get_one(soup_server_message_get_request_headers(message), "Cookie");
    if (!header || !sessions) return false;
    gint64 now = g_get_monotonic_time();
    g_auto(GStrv) cookies = g_strsplit(header, ";", -1);
    for (char **cookie = cookies; *cookie; ++cookie) {
        const char *part = g_strstrip(*cookie);
        if (!g_str_has_prefix(part, "bloodline=")) continue;
        GHashTableIter iterator;
        gpointer token, expiry_ptr;
        g_hash_table_iter_init(&iterator, sessions);
        while (g_hash_table_iter_next(&iterator, &token, &expiry_ptr)) {
            if (*(gint64 *)expiry_ptr < now) {
                g_hash_table_iter_remove(&iterator);
                continue;
            }
            if (same_secret(part + strlen("bloodline="), token)) return true;
        }
    }
    return false;
}

static void redirect(SoupServerMessage *message, const char *to) {
    soup_message_headers_replace(soup_server_message_get_response_headers(message), "Location", to);
    soup_server_message_set_status(message, SOUP_STATUS_SEE_OTHER, NULL);
}

static void reply(SoupServerMessage *message, guint status, const char *type, const char *body) {
    soup_server_message_set_status(message, status, NULL);
    soup_server_message_set_response(message, type, SOUP_MEMORY_COPY, body, strlen(body));
}

static void login(SoupServerMessage *message) {
    if (strcmp(soup_server_message_get_method(message), "POST")) {
        reply(message, SOUP_STATUS_OK, "text/html; charset=utf-8", LOGIN_PAGE);
        return;
    }
    gint64 now = g_get_monotonic_time();
    if (now < locked_until) {
        reply(message, 429, "text/plain", "Too many wrong passwords. Wait a minute.");
        return;
    }
    SoupMessageBody *body = soup_server_message_get_request_body(message);
    if (!body || body->length < 0 || body->length > MAX_LOGIN_BODY) {
        reply(message, SOUP_STATUS_BAD_REQUEST, "text/plain", "Invalid login request.");
        return;
    }
    g_autofree char *form_text = g_strndup(body->data ? body->data : "", (gsize)body->length);
    g_autoptr(GHashTable) form = soup_form_decode(form_text);
    const char *given = g_hash_table_lookup(form, "password");
    if (!given || !same_secret(given, password)) {
        if (++failures >= MAX_FAILURES) {
            failures = 0;
            locked_until = now + LOCKOUT;
        }
        reply(message, SOUP_STATUS_UNAUTHORIZED, "text/plain", "Wrong password.");
        return;
    }
    failures = 0;
    char *token = random_token(NULL);
    if (!token) {
        soup_server_message_set_status(message, SOUP_STATUS_INTERNAL_SERVER_ERROR, NULL);
        return;
    }
    if (g_hash_table_size(sessions) >= MAX_SESSIONS) {
        GHashTableIter iterator;
        gpointer key, val;
        gpointer oldest_key = NULL;
        gint64 oldest_exp = G_MAXINT64;
        g_hash_table_iter_init(&iterator, sessions);
        while (g_hash_table_iter_next(&iterator, &key, &val)) {
            gint64 exp = *(gint64 *)val;
            if (exp < now) g_hash_table_iter_remove(&iterator);
            else if (exp < oldest_exp) { oldest_exp = exp; oldest_key = key; }
        }
        if (g_hash_table_size(sessions) >= MAX_SESSIONS && oldest_key)
            g_hash_table_remove(sessions, oldest_key);
    }
    gint64 *expiry = g_new(gint64, 1);
    *expiry = now + SESSION_TTL;
    g_hash_table_replace(sessions, token, expiry);
    g_autofree char *cookie = g_strdup_printf("bloodline=%s; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000", token);
    soup_message_headers_append(soup_server_message_get_response_headers(message), "Set-Cookie", cookie);
    redirect(message, "/");
}

static const char *type_of(const char *path) {
    static const char *const types[][2] = {
        {".html", "text/html; charset=utf-8"}, {".js", "text/javascript; charset=utf-8"},
        {".css", "text/css; charset=utf-8"}, {".svg", "image/svg+xml"}, {".png", "image/png"},
        {".ttf", "font/ttf"}, {".webmanifest", "application/manifest+json"}};
    for (size_t i = 0; i < G_N_ELEMENTS(types); ++i)
        if (g_str_has_suffix(path, types[i][0])) return types[i][1];
    return "application/octet-stream";
}

static void http(SoupServer *unused_server, SoupServerMessage *message, const char *path, GHashTable *query, gpointer unused) {
    (void)unused_server;
    (void)query;
    (void)unused;
    SoupMessageHeaders *headers = soup_server_message_get_response_headers(message);
    soup_message_headers_replace(headers, "Cache-Control", "no-store");
    soup_message_headers_replace(headers, "X-Content-Type-Options", "nosniff");
    soup_message_headers_replace(headers, "X-Frame-Options", "DENY");
    if (!strcmp(path, "/login")) {
        login(message);
        return;
    }
    /* iOS fetches these without the cookie when adding to the home screen. */
    if (!signed_in(message) && strcmp(path, "/manifest.webmanifest") && strcmp(path, "/icon-180.png") &&
        strcmp(path, "/icon-512.png")) {
        redirect(message, "/login");
        return;
    }
    const char *method = soup_server_message_get_method(message);
    g_autofree char *wanted = g_build_filename(root, strcmp(path, "/") ? path : "index.html", NULL);
    char resolved[PATH_MAX];
    char *body = NULL;
    gsize length = 0;
    /* realpath follows links and "..", so whatever leaves the view folder is refused. */
    if (strcmp(method, "GET") || !realpath(wanted, resolved) || !g_str_has_prefix(resolved, root) ||
        resolved[strlen(root)] != '/' || !g_file_get_contents(resolved, &body, &length, NULL)) {
        soup_server_message_set_status(message, SOUP_STATUS_NOT_FOUND, NULL);
        return;
    }
    soup_server_message_set_status(message, SOUP_STATUS_OK, NULL);
    soup_server_message_set_response(message, type_of(resolved), SOUP_MEMORY_TAKE, body, length);
}

/* A status set here stops the WebSocket upgrade. The Origin check keeps other
 * web pages in the same browser from using the cookie. */
static void gate(SoupServer *unused_server, SoupServerMessage *message, const char *path, GHashTable *query, gpointer unused) {
    (void)unused_server;
    (void)path;
    (void)query;
    (void)unused;
    if (!signed_in(message)) {
        soup_server_message_set_status(message, SOUP_STATUS_UNAUTHORIZED, NULL);
        return;
    }
    SoupMessageHeaders *headers = soup_server_message_get_request_headers(message);
    const char *origin = soup_message_headers_get_one(headers, "Origin");
    const char *host = soup_message_headers_get_one(headers, "Host");
    const char *authority = origin ? strstr(origin, "://") : NULL;
    if (!authority || !host || g_ascii_strcasecmp(authority + 3, host))
        soup_server_message_set_status(message, SOUP_STATUS_FORBIDDEN, NULL);
}

/* The message is re-written from the parsed object, so the app reads exactly the
 * "op" that was checked, even if the sender gave it twice. */
static void received(SoupWebsocketConnection *client, gint type, GBytes *bytes, gpointer unused) {
    (void)unused;
    if (type != SOUP_WEBSOCKET_DATA_TEXT || !g_list_find(clients, client)) return;
    gsize length = 0;
    const char *data = g_bytes_get_data(bytes, &length);
    if (!data || !length) return;
    g_autoptr(JsonParser) parser = json_parser_new();
    if (!json_parser_load_from_data(parser, data, (gssize)length, NULL)) return;
    JsonNode *node = json_parser_get_root(parser);
    if (!node || !JSON_NODE_HOLDS_OBJECT(node)) return;
    JsonNode *op = json_object_get_member(json_node_get_object(node), "op");
    if (!op || !JSON_NODE_HOLDS_VALUE(op) || json_node_get_value_type(op) != G_TYPE_STRING) return;
    if (!g_strv_contains(ALLOWED, json_node_get_string(op))) {
        if (!g_strv_contains(QUIET, json_node_get_string(op)))
            soup_websocket_connection_send_text(client, "{\"kind\":\"notice\",\"data\":\"That can only be done on the PC.\"}");
        return;
    }
    g_autofree char *clean = json_to_string(node, FALSE);
    deliver_to(clean, strlen(clean));
}

static void gone(SoupWebsocketConnection *client, gpointer unused) {
    (void)unused;
    GList *found = g_list_find(clients, client);
    if (!found) return;
    clients = g_list_delete_link(clients, found);
    g_object_unref(client);
}

static void connected(SoupServer *unused_server, SoupServerMessage *message, const char *path,
                      SoupWebsocketConnection *client, gpointer unused) {
    (void)unused_server;
    (void)message;
    (void)path;
    (void)unused;
    soup_websocket_connection_set_max_incoming_payload_size(client, MAX_MESSAGE);
#if SOUP_CHECK_VERSION(3, 8, 0)
    /* Without this libsoup closes the connection at 128 KiB, less than one photo. */
    soup_websocket_connection_set_max_total_message_size(client, MAX_MESSAGE);
#endif
    /* A sleeping phone stops answering; dropping it frees what is queued for it. */
    soup_websocket_connection_set_keepalive_interval(client, 20);
#if SOUP_CHECK_VERSION(3, 6, 0)
    soup_websocket_connection_set_keepalive_pong_timeout(client, 10);
#endif
    g_signal_connect(client, "message", G_CALLBACK(received), NULL);
    g_signal_connect(client, "closed", G_CALLBACK(gone), NULL);
    clients = g_list_prepend(clients, g_object_ref(client));
}

bool web_start(const char *view_dir, const char *state_dir, guint port, WebSink sink, GError **error) {
    if (server) return true;
    char resolved[PATH_MAX];
    if (!realpath(view_dir, resolved)) {
        g_set_error(error, G_FILE_ERROR, G_FILE_ERROR_NOENT, "No view folder at %s.", view_dir);
        return false;
    }
    char *secret = load_password(state_dir, error);
    if (!secret) return false;
    SoupServer *next = soup_server_new(NULL, NULL);
    soup_server_add_handler(next, NULL, http, NULL, NULL);
    soup_server_add_handler(next, "/bridge", gate, NULL, NULL);
    soup_server_add_websocket_handler(next, "/bridge", NULL, NULL, connected, NULL, NULL);
    if (!soup_server_listen_local(next, port, SOUP_SERVER_LISTEN_IPV4_ONLY, error)) {
        g_object_unref(next);
        g_free(secret);
        return false;
    }
    server = next;
    password = secret;
    root = g_strdup(resolved);
    deliver_to = sink;
    failures = 0;
    locked_until = 0;
    sessions = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, g_free);
    return true;
}

void web_stop(void) {
    if (!server) return;
    GList *open_clients = g_steal_pointer(&clients);
    for (GList *item = open_clients; item; item = item->next) {
        SoupWebsocketConnection *client = item->data;
        if (soup_websocket_connection_get_state(client) == SOUP_WEBSOCKET_STATE_OPEN)
            soup_websocket_connection_close(client, SOUP_WEBSOCKET_CLOSE_GOING_AWAY, "Remote is off");
    }
    g_list_free_full(open_clients, g_object_unref);
    soup_server_disconnect(server);
    g_clear_object(&server);
    g_clear_pointer(&sessions, g_hash_table_unref);
    g_clear_pointer(&password, g_free);
    g_clear_pointer(&root, g_free);
}

/* The state carries the stored API keys. The remote view cannot edit them, so it never gets them. */
static char *without_keys(const char *text) {
    g_autoptr(JsonParser) outer = json_parser_new();
    g_autoptr(JsonParser) inner = json_parser_new();
    if (!json_parser_load_from_data(outer, text, -1, NULL)) return NULL;
    JsonNode *outer_root = json_parser_get_root(outer);
    if (!outer_root || !JSON_NODE_HOLDS_OBJECT(outer_root)) return NULL;
    JsonObject *message = json_node_get_object(outer_root);
    JsonNode *data_node = json_object_get_member(message, "data");
    if (!data_node || !JSON_NODE_HOLDS_VALUE(data_node) || json_node_get_value_type(data_node) != G_TYPE_STRING)
        return NULL;
    const char *raw_data = json_node_get_string(data_node);
    if (!raw_data || !json_parser_load_from_data(inner, raw_data, -1, NULL))
        return NULL;
    JsonNode *state = json_parser_get_root(inner);
    if (!state || !JSON_NODE_HOLDS_OBJECT(state)) return NULL;
    JsonNode *bindings = json_object_get_member(json_node_get_object(state), "bindings");
    if (bindings && JSON_NODE_HOLDS_ARRAY(bindings)) {
        JsonArray *list = json_node_get_array(bindings);
        for (guint i = 0; i < json_array_get_length(list); ++i) {
            JsonNode *item = json_array_get_element(list, i);
            if (item && JSON_NODE_HOLDS_OBJECT(item))
                json_object_set_string_member(json_node_get_object(item), "api_key", "");
        }
    }
    g_autofree char *data = json_to_string(state, FALSE);
    json_object_set_string_member(message, "data", data);
    return json_to_string(outer_root, FALSE);
}

/* Terminal output and local preview payloads stay on the desktop. */
void web_broadcast(const char *json, size_t length) {
    if (!clients || g_strstr_len(json, (gssize)MIN(length, 64), "\"kind\":\"terminal") ||
        g_strstr_len(json, (gssize)MIN(length, 64), "\"kind\":\"artifact")) return;
    g_autofree char *text = g_utf8_make_valid(json, (gssize)length);
    if (g_str_has_prefix(text, "{\"kind\":\"state\"")) {
        char *clean = without_keys(text);
        if (!clean) return; /* rather nothing than a key */
        g_free(text);
        text = clean;
    }
    for (GList *item = clients; item; item = item->next)
        if (soup_websocket_connection_get_state(item->data) == SOUP_WEBSOCKET_STATE_OPEN)
            soup_websocket_connection_send_text(item->data, text);
}

const char *web_password(void) { return password; }

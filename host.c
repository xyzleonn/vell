#define _GNU_SOURCE
#include <errno.h>
#include <stdio.h>
#include <fcntl.h>
#include <glib-unix.h>
#include <gio/gunixsocketaddress.h>
#ifndef __APPLE__
#include <gtk/gtk.h>
#endif
#include <json-glib/json-glib.h>
#include <limits.h>
#ifndef __APPLE__
#include <pty.h>
#else
#include <util.h>
#define renameat2 renameatx_np
#define st_ctim st_ctimespec
#define RENAME_NOREPLACE RENAME_EXCL
#endif
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <sys/ioctl.h>
#ifndef __APPLE__
#include <sys/prctl.h>
#endif
#include <sys/wait.h>
#include <unistd.h>
#ifndef __APPLE__
#include <webkit2/webkit2.h>
#endif
#include "web.h"

#define MAX_EVENT (4u * 1024u * 1024u)
#define MAX_TX (4u * 1024u * 1024u)
#define REMOTE_PORT 8787

typedef struct {
    GPid pid;
    char *key;
    int input, output, error;
    guint input_id, output_id, error_id, child_id, stop_id;
    bool terminal, lines, close_input, skipping_line;
    GString *line;
    GByteArray *pending;
    size_t pending_pos;
} Child;

static GQueue events = G_QUEUE_INIT;
static GHashTable *children;
static GSocketService *agent_service;
static guint tick_id, sigterm_id, sigint_id;
#ifndef __APPLE__
static GtkWidget *window, *layout, *stack, *preview_box;
static bool framed, frame_shown;
static WebKitWebView *shell_view, *preview_view;
static WebKitWebView *parked;
static bool agent_tab, halted, browser_allowed;
static unsigned browser_epoch;
static char *shell_uri, *preview_address, *artifact_uri, *assets_directory;
static guint preview_retry, close_timeout_id;
static unsigned preview_attempts;
static bool preview_load_failed;
#endif
static bool closed;
#ifndef __APPLE__
static GSubprocess *artery_picker;
static gboolean webkit_choose_files(WebKitWebView *view, WebKitFileChooserRequest *request, gpointer data);
#endif
static int state_lock = -1;
static char *view_directory;

static char *copy_text(const char *text, size_t length) {
    return g_strndup(text, length);
}

static const char *json_str_member(JsonObject *object, const char *name, const char *fallback) {
    JsonNode *member = json_object_get_member(object, name);
    if (!member || !JSON_NODE_HOLDS_VALUE(member) || json_node_get_value_type(member) != G_TYPE_STRING)
        return fallback;
    const char *value = json_node_get_string(member);
    return value ? value : fallback;
}

static gboolean close_on_signal(gpointer id_ptr) {
    if (id_ptr) *(guint *)id_ptr = 0;
    closed = true;
    return G_SOURCE_REMOVE;
}

static char *encode_event(const char *op, const char *key, const char *data, size_t length) {
    g_autoptr(JsonBuilder) builder = json_builder_new();
    json_builder_begin_object(builder);
    json_builder_set_member_name(builder, "op");
    json_builder_add_string_value(builder, op);
    json_builder_set_member_name(builder, "key");
    json_builder_add_string_value(builder, key ? key : "");
    json_builder_set_member_name(builder, "data");
    g_autofree char *value = g_utf8_make_valid(data ? data : "", length);
    json_builder_add_string_value(builder, value);
    json_builder_end_object(builder);
    g_autoptr(JsonNode) root = json_builder_get_root(builder);
    return json_to_string(root, FALSE);
}

static void event(const char *op, const char *key, const char *data, size_t length) {
    g_queue_push_tail(&events, encode_event(op, key, data, length));
}

#include "ssh-backend.inc"

/* Once every 20 seconds the app looks for automations that are due. */
static gboolean tick(gpointer unused) {
    (void)unused;
    g_autoptr(GDateTime) now = g_date_time_new_now_local();
    g_autofree char *stamp = g_date_time_format(now, "%Y-%m-%d %H:%M");
    g_queue_push_tail(&events, g_strdup_printf("{\"op\":\"tick\",\"data\":\"%s\",\"epoch\":%" G_GINT64_FORMAT "}",
                                               stamp, g_date_time_to_unix(now)));
    return G_SOURCE_CONTINUE;
}

#ifdef __APPLE__
static void mac_remote_status(const char *script);
#endif
static void remote_message(const char *json, size_t length) {
    g_queue_push_tail(&events, g_strndup(json, length));
}

/* The Remote switch is handled here and never reaches the app or the remote side.
 * {"op":"remote"} asks for the state, "on" changes it. */
static void ssh_picker(void);
static bool remote_switch(const char *json) {
    if (!strstr(json, "\"remote\"") && !strstr(json, "\"sshPicker\"")) return false;
    g_autoptr(JsonParser) parser = json_parser_new();
    if (!json_parser_load_from_data(parser, json, -1, NULL)) return false;
    JsonNode *node = json_parser_get_root(parser);
    if (!node || !JSON_NODE_HOLDS_OBJECT(node)) return false;
    JsonObject *request = json_node_get_object(node);
    const char *op = json_str_member(request, "op", "");
    if (!g_strcmp0(op, "sshPicker")) { ssh_picker(); return true; }
    if (g_strcmp0(op, "remote")) return false;
    if (ssh_window) return true;
    g_autoptr(GError) error = NULL;
    if (json_object_has_member(request, "on")) {
        if (json_object_get_boolean_member_with_default(request, "on", FALSE)) {
            const char *override = g_getenv("BLOOD_WORKSPACE_STATE");
            g_autofree char *state = override && *override ? g_strdup(override) :
                g_build_filename(g_get_user_state_dir(), "blood-workspace", NULL);
            web_start(view_directory, state, REMOTE_PORT, remote_message, &error);
        } else web_stop();
    }
    g_autoptr(JsonBuilder) status = json_builder_new();
    json_builder_begin_object(status);
    json_builder_set_member_name(status, "on");
    json_builder_add_boolean_value(status, web_password() != NULL);
    json_builder_set_member_name(status, "password");
    json_builder_add_string_value(status, web_password() ? web_password() : "");
    json_builder_set_member_name(status, "port");
    json_builder_add_int_value(status, REMOTE_PORT);
    json_builder_set_member_name(status, "error");
    json_builder_add_string_value(status, error ? error->message : "");
    json_builder_end_object(status);
    g_autoptr(JsonNode) status_root = json_builder_get_root(status);
    g_autofree char *data = json_to_string(status_root, FALSE);
    g_autoptr(JsonNode) quoted = json_node_init_string(json_node_alloc(), data);
    g_autofree char *literal = json_to_string(quoted, FALSE);
    g_autofree char *script = g_strdup_printf("window.receive?.({kind:\"remote\",data:%s})", literal);
#ifdef __APPLE__
    mac_remote_status(script);
#else
    webkit_web_view_evaluate_javascript(shell_view, script, -1, NULL, NULL, NULL, NULL, NULL);
#endif
    return true;
}

#ifndef __APPLE__
static void capture_viewport(void);
static void browser_message(WebKitUserContentManager *manager, WebKitJavascriptResult *result, gpointer unused) {
    (void)manager;
    (void)unused;
    JSCValue *message = webkit_javascript_result_get_js_value(result);
    g_autoptr(JSCValue) op = jsc_value_object_get_property(message, "op");
    g_autofree char *operation = jsc_value_to_string(op);
    if (operation && !strcmp(operation, "saveArtifact")) {
        g_autoptr(JSCValue) name = jsc_value_object_get_property(message, "name");
        g_autoptr(JSCValue) data = jsc_value_object_get_property(message, "data");
        g_autofree char *filename = jsc_value_to_string(name);
        g_autofree char *encoded = jsc_value_to_string(data);
        if (!*filename || strchr(filename, '/') || strlen(encoded) > 12 * 1024 * 1024) return;
        GtkFileChooserNative *panel = gtk_file_chooser_native_new("Save a copy", GTK_WINDOW(window),
            GTK_FILE_CHOOSER_ACTION_SAVE, "_Save", "_Cancel");
        gtk_file_chooser_set_current_name(GTK_FILE_CHOOSER(panel), filename);
        gtk_file_chooser_set_do_overwrite_confirmation(GTK_FILE_CHOOSER(panel), TRUE);
        if (gtk_native_dialog_run(GTK_NATIVE_DIALOG(panel)) == GTK_RESPONSE_ACCEPT) {
            g_autofree char *path = gtk_file_chooser_get_filename(GTK_FILE_CHOOSER(panel));
            gsize size = 0;
            g_autofree guchar *bytes = g_base64_decode(encoded, &size);
            if (!path || !g_file_set_contents(path, (const char *)bytes, size, NULL))
                event("hostError", "", "Save failed.", 12);
        }
        g_object_unref(panel);
        return;
    }
    char *json = jsc_value_to_json(message, 0);
    if (json && !strcmp(json, "{\"op\":\"captureViewport\"}")) {
        capture_viewport();
        g_free(json);
        return;
    }
    if (json && strlen(json) < MAX_EVENT && !remote_switch(json)) g_queue_push_tail(&events, json);
    else g_free(json);
}

static bool is_local_uri(const char *address) {
    if (!address) return false;
    g_autoptr(GUri) uri = g_uri_parse(address, G_URI_FLAGS_NONE, NULL);
    if (!uri || !g_uri_get_scheme(uri) || !g_uri_get_host(uri) || g_uri_get_userinfo(uri)) return false;
    const char *scheme = g_uri_get_scheme(uri);
    const char *host = g_uri_get_host(uri);
    if (strcmp(scheme, "http") && strcmp(scheme, "https")) return false;
    return !strcmp(host, "127.0.0.1") || !strcmp(host, "localhost") || !strcmp(host, "::1");
}

/* The browser goes anywhere on the web, but never to local files or other programs' schemes. */
static bool browsable(const char *uri) {
    if (!uri) return false;
    const char *schemes[] = { "http:", "https:", "about:", "blob:", "data:" };
    for (size_t i = 0; i < G_N_ELEMENTS(schemes); i++)
        if (!g_ascii_strncasecmp(uri, schemes[i], strlen(schemes[i]))) return true;
    return false;
}

static gboolean navigation(WebKitWebView *view, WebKitPolicyDecision *decision, WebKitPolicyDecisionType type, gpointer unused) {
    (void)unused;
    if (type == WEBKIT_POLICY_DECISION_TYPE_RESPONSE) {
        if (view == shell_view || webkit_response_policy_decision_is_mime_type_supported(WEBKIT_RESPONSE_POLICY_DECISION(decision))) return FALSE;
        webkit_policy_decision_ignore(decision);
        const char *message = "The browser cannot download files.";
        event("hostError", "", message, strlen(message));
        return TRUE;
    }
    WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(decision));
    const char *uri = webkit_uri_request_get_uri(webkit_navigation_action_get_request(action));
    bool allowed = view == shell_view ? (!g_strcmp0(uri, shell_uri) || (artifact_uri && !g_strcmp0(uri, artifact_uri))) : browsable(uri);
    if (type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && allowed) return FALSE;
    webkit_policy_decision_ignore(decision);
    // There is one page, so a link that wants a new window opens in it.
    if (view != shell_view && allowed) webkit_web_view_load_uri(view, uri);
    return TRUE;
}

/* window.open: the same single page. */
static GtkWidget *popup(WebKitWebView *view, WebKitNavigationAction *action, gpointer unused) {
    (void)unused;
    const char *uri = webkit_uri_request_get_uri(webkit_navigation_action_get_request(action));
    if (uri && browsable(uri)) webkit_web_view_load_uri(view, uri);
    return NULL;
}

/* Logins and cookies stay between starts, apart from the app's own page. */
static WebKitWebContext *browser_context(void) {
    static WebKitWebContext *context;
    if (context) return context;
    g_autofree char *data = g_build_filename(g_get_user_data_dir(), "bloodline", "browser", NULL);
    g_autofree char *cache = g_build_filename(g_get_user_cache_dir(), "bloodline", "browser", NULL);
    g_mkdir_with_parents(data, 0700);
    g_autoptr(WebKitWebsiteDataManager) manager = webkit_website_data_manager_new("base-data-directory", data, "base-cache-directory", cache, NULL);
    context = webkit_web_context_new_with_website_data_manager(manager);
    g_autofree char *cookies = g_build_filename(data, "cookies.sqlite", NULL);
    webkit_cookie_manager_set_persistent_storage(webkit_web_context_get_cookie_manager(context), cookies, WEBKIT_COOKIE_PERSISTENT_STORAGE_SQLITE);
    return context;
}

static void preview_moved(GObject *view, GParamSpec *unused, gpointer data) {
    (void)unused;
    (void)data;
    const char *uri = webkit_web_view_get_uri(WEBKIT_WEB_VIEW(view));
    if (!uri || WEBKIT_WEB_VIEW(view) != preview_view || (!g_str_has_prefix(uri, "http:") && !g_str_has_prefix(uri, "https:"))) return;
    g_free(preview_address);
    preview_address = g_strdup(uri);
    event(agent_tab ? "webAgentUrl" : "webUrl", "", uri, strlen(uri));
}

static gboolean permission(WebKitWebView *view, WebKitPermissionRequest *request, gpointer unused) {
    (void)view;
    (void)unused;
    webkit_permission_request_deny(request);
    return TRUE;
}

static gboolean rebuilt_ui, close_asked;

static gboolean close_timeout(gpointer unused) {
    (void)unused;
    close_timeout_id = 0;
    closed = true;
    return G_SOURCE_REMOVE;
}

static gboolean closing(GtkWidget *widget, GdkEvent *unused, gpointer data) {
    (void)widget;
    (void)unused;
    (void)data;
    if (!rebuilt_ui || !shell_view || webkit_web_view_is_loading(shell_view)) closed = true;
    else if (!close_asked) {
        // View2's close button hands unsaved notes and drafts to the engine before it quits.
        close_asked = TRUE;
        webkit_web_view_evaluate_javascript(shell_view, "document.getElementById('quit').click()", -1,
                                            NULL, NULL, NULL, NULL, NULL);
        close_timeout_id = g_timeout_add_seconds(2, close_timeout, NULL);
    }
    return TRUE;
}

static void serve_agents(void);

int32_t bw_init(const char *directory, size_t length) {
    g_autofree char *base = copy_text(directory, length);
    g_autofree char *view_name = g_path_get_basename(base);
    rebuilt_ui = !strcmp(view_name, "view2");
    // The rebuilt interface is its own app, as in the macOS bundle.
    g_set_prgname(rebuilt_ui ? "vell" : "bloodline");
    if (!gtk_init_check(NULL, NULL)) return 0;
    g_autofree char *page = g_build_filename(base, "index.html", NULL);
    g_autofree char *uri = g_filename_to_uri(page, NULL, NULL);
    if (!uri || !g_file_test(page, G_FILE_TEST_IS_REGULAR)) return 0;
    signal(SIGPIPE, SIG_IGN);
    sigterm_id = g_unix_signal_add(SIGTERM, close_on_signal, &sigterm_id);
    sigint_id = g_unix_signal_add(SIGINT, close_on_signal, &sigint_id);
    children = g_hash_table_new(g_str_hash, g_str_equal);
    assets_directory = g_strdup(base);
    if (rebuilt_ui) {
        g_autofree char *parent = g_path_get_dirname(base);
        g_autofree char *remote_pwa = g_build_filename(parent, "remote", NULL);
        g_autofree char *remote_pwa_index = g_build_filename(remote_pwa, "index.html", NULL);
        g_autofree char *remote_view = g_build_filename(parent, "view", NULL);
        g_autofree char *remote_index = g_build_filename(remote_view, "index.html", NULL);
        if (g_file_test(remote_pwa_index, G_FILE_TEST_IS_REGULAR)) view_directory = g_steal_pointer(&remote_pwa);
        else if (g_file_test(remote_index, G_FILE_TEST_IS_REGULAR)) view_directory = g_steal_pointer(&remote_view);
        else view_directory = g_strdup(base);
    } else {
        view_directory = g_strdup(base);
    }
    shell_uri = g_steal_pointer(&uri);
    window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), rebuilt_ui ? "Vell" : "Bloodline");
    // Keep the title bar and bottom controls reachable on smaller displays.
    GdkDisplay *display = gtk_widget_get_display(window);
    GdkMonitor *monitor = gdk_display_get_primary_monitor(display);
    if (!monitor) monitor = gdk_display_get_monitor(display, 0);
    GdkRectangle area = {0, 0, 1440, 900};
    if (monitor) gdk_monitor_get_workarea(monitor, &area);
    gtk_window_set_default_size(GTK_WINDOW(window), MIN(1440, area.width), MIN(900, area.height));
    gtk_widget_set_name(window, "bloodline");
    g_signal_connect(window, "delete-event", G_CALLBACK(closing), NULL);
    // A display without a DPI makes WebKit lay the page out at a negative size.
    GdkScreen *screen = gtk_widget_get_screen(window);
    if (gdk_screen_get_resolution(screen) <= 0) gdk_screen_set_resolution(screen, 96);
    layout = gtk_paned_new(GTK_ORIENTATION_HORIZONTAL);
    gtk_container_add(GTK_CONTAINER(window), layout);
    g_autoptr(WebKitWebContext) shell_context = webkit_web_context_new_ephemeral();
    webkit_web_context_set_cache_model(shell_context, WEBKIT_CACHE_MODEL_DOCUMENT_VIEWER);
    shell_view = WEBKIT_WEB_VIEW(g_object_new(WEBKIT_TYPE_WEB_VIEW, "web-context", shell_context, NULL));
    WebKitUserContentManager *bridge = webkit_web_view_get_user_content_manager(shell_view);
    g_signal_connect(bridge, "script-message-received::blood", G_CALLBACK(browser_message), NULL);
    g_autofree char *runner = g_build_filename(base, "artifact.html", NULL);
    if (g_file_test(runner, G_FILE_TEST_IS_REGULAR)) {
        // Script messages on GTK carry no frame identity. Keep the handler out of
        // the page world and relay DOM events in the top frame of the shell only.
        artifact_uri = g_filename_to_uri(runner, NULL, NULL);
        const char *allowed[] = { shell_uri, NULL };
        webkit_user_content_manager_register_script_message_handler_in_world(bridge, "blood", "vell");
        WebKitUserScript *relay = webkit_user_script_new_for_world(
            "document.addEventListener('vell-command',()=>{const root=document.documentElement;"
            "const s=root.getAttribute('data-vell-command');root.removeAttribute('data-vell-command');"
            "if(s)window.webkit.messageHandlers.blood.postMessage(JSON.parse(s))})",
            WEBKIT_USER_CONTENT_INJECT_TOP_FRAME, WEBKIT_USER_SCRIPT_INJECT_AT_DOCUMENT_START,
            "vell", allowed, NULL);
        webkit_user_content_manager_add_script(bridge, relay);
        webkit_user_script_unref(relay);
    } else webkit_user_content_manager_register_script_message_handler(bridge, "blood");
    WebKitSettings *shell_settings = webkit_web_view_get_settings(shell_view);
    webkit_settings_set_enable_developer_extras(shell_settings, FALSE);
    webkit_settings_set_enable_page_cache(shell_settings, FALSE);
    webkit_settings_set_enable_dns_prefetching(shell_settings, FALSE);
    GdkRGBA black = {0.039, 0.039, 0.039, 1};
    webkit_web_view_set_background_color(shell_view, &black);
    g_signal_connect(shell_view, "decide-policy", G_CALLBACK(navigation), NULL);
    g_signal_connect(shell_view, "run-file-chooser", G_CALLBACK(webkit_choose_files), NULL);
    // The interface is text and short transitions: drawing it on the CPU starts faster and uses less memory.
    webkit_settings_set_hardware_acceleration_policy(shell_settings,
                                                     WEBKIT_HARDWARE_ACCELERATION_POLICY_NEVER);
    stack = gtk_overlay_new();
    gtk_container_add(GTK_CONTAINER(stack), GTK_WIDGET(shell_view));
    gtk_paned_pack1(GTK_PANED(layout), stack, TRUE, FALSE);
    preview_box = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
    gtk_widget_set_no_show_all(preview_box, TRUE);
    gtk_paned_pack2(GTK_PANED(layout), preview_box, TRUE, FALSE);
    gtk_widget_show_all(window);
    tick_id = g_timeout_add_seconds(20, tick, NULL);
    webkit_web_view_load_uri(shell_view, shell_uri);
    if (!ssh_window) serve_agents();
    return 1;
}

int64_t bw_next(char *buffer, size_t capacity) {
    // Always pump pending GTK/WebKit events briefly even when our queue is non-empty
    // so UI input, repaints, and evaluate_javascript IPC never starve during bursts.
    for (unsigned pumped = 0; !closed && pumped < 16 && g_main_context_pending(NULL); ++pumped) {
        g_main_context_iteration(NULL, FALSE);
    }
    while (!closed && g_queue_is_empty(&events)) g_main_context_iteration(NULL, TRUE);
    if (closed) return -1;
    g_autofree char *json = g_queue_pop_head(&events);
    size_t length = strlen(json);
    if (length > capacity) return 0;
    memcpy(buffer, json, length);
    return length;
}

void bw_display(const char *json, size_t length) {
    if (ssh_backend) { ssh_display(json, length); return; }
    if (closed || !shell_view) return;
    web_broadcast(json, length);
    static const char prefix[] = "window.receive?.(";
    const size_t prefix_len = sizeof prefix - 1;
    const size_t total = prefix_len + length + 1;
    g_autofree char *script = g_malloc(total + 1);
    memcpy(script, prefix, prefix_len);
    memcpy(script + prefix_len, json, length);
    script[prefix_len + length] = ')';
    script[total] = '\0';
    webkit_web_view_evaluate_javascript(shell_view, script, (gssize)total, NULL, NULL, NULL, NULL, NULL);
}

static gboolean reload_preview(gpointer unused) {
    (void)unused;
    preview_retry = 0;
    if (preview_view && preview_address) webkit_web_view_load_uri(preview_view, preview_address);
    return G_SOURCE_REMOVE;
}

static gboolean preview_failed(WebKitWebView *view, WebKitLoadEvent phase, const char *uri, GError *reason, gpointer unused) {
    (void)phase;
    (void)unused;
    // Only a server on this computer may still be starting; other failures show WebKit's own page.
    if (view != preview_view || !is_local_uri(uri) || !preview_address ||
        g_error_matches(reason, WEBKIT_NETWORK_ERROR, WEBKIT_NETWORK_ERROR_CANCELLED)) return FALSE;
    preview_load_failed = true;
    if (preview_attempts++ < 15) {
        if (!preview_retry) preview_retry = g_timeout_add(700, reload_preview, NULL);
        return TRUE;
    }
    const char *message = "The preview did not respond. Check the launch command and local URL.";
    event("hostError", "", message, strlen(message));
    return FALSE;
}

static void preview_progress(WebKitWebView *view, WebKitLoadEvent stage, gpointer unused) {
    (void)unused;
    if (view != preview_view) return;
    if (stage == WEBKIT_LOAD_STARTED) preview_load_failed = false;
    if (stage == WEBKIT_LOAD_FINISHED && !preview_load_failed && preview_address)
        event("webReady", "", preview_address, strlen(preview_address));
}

static void switch_browser(bool agent) {
    if (agent && (halted || !browser_allowed)) return;
    if (agent == agent_tab) return;
    if (preview_retry) g_source_remove(preview_retry);
    preview_retry = preview_attempts = 0;
    WebKitWebView *old = preview_view;
    if (old) {
        webkit_web_view_evaluate_javascript(old, "window.cancelPick?.()", -1, "vein-agent", NULL, NULL, NULL, NULL);
        gtk_widget_hide(GTK_WIDGET(old));
    }
    preview_view = parked;
    parked = old;
    agent_tab = agent;
    g_clear_pointer(&preview_address, g_free);
    if (preview_view) {
        gtk_widget_show(GTK_WIDGET(preview_view));
        if (frame_shown) gtk_widget_show(preview_box);
        preview_moved(G_OBJECT(preview_view), NULL, NULL);
    } else gtk_widget_hide(preview_box);
}

#include "browser-common.inc"
static void picked(GObject *view, GAsyncResult *result, gpointer unused) {
    (void)unused;
    g_autoptr(JSCValue) value = webkit_web_view_call_async_javascript_function_finish(WEBKIT_WEB_VIEW(view), result, NULL);
    if (!value || WEBKIT_WEB_VIEW(view) != preview_view) return;
    g_autofree char *text = jsc_value_to_string(value);
    if (text && *text) event("webPicked", "", text, strlen(text));
}

static void pick_element(void) {
    webkit_web_view_call_async_javascript_function(preview_view,
        PICK_SCRIPT,
        -1, NULL, "vein-agent", NULL, NULL, picked, NULL);
    gtk_widget_grab_focus(GTK_WIDGET(preview_view));
}

static void discard_agent(void) {
    browser_epoch++;
    switch_browser(false);
    if (parked) gtk_widget_destroy(GTK_WIDGET(parked));
    parked = NULL;
}

void bw_browser_access(int32_t enabled) {
    if (ssh_backend || browser_allowed == (enabled != 0)) return;
    browser_allowed = enabled != 0;
    if (!browser_allowed) discard_agent();
}

void bw_preview(const char *url, size_t length) {
    if (ssh_backend) return;
    g_autofree char *address = length ? copy_text(url, length) : NULL;
    if (!address) {
        browser_epoch++;
        if (parked) gtk_widget_destroy(GTK_WIDGET(parked));
        parked = NULL;
        agent_tab = false;
    }
    if (address && (!strcmp(address, "mine") || !strcmp(address, "agent"))) {
        switch_browser(!strcmp(address, "agent"));
        return;
    }
    if (address && !strcmp(address, "pick")) {
        if (preview_view) pick_element();
        return;
    }
    if (address && !strcmp(address, "resume")) { halted = false; return; }
    if (address && !strcmp(address, "halt")) {
        halted = true;
        discard_agent();
        return;
    }
    if (preview_retry) g_source_remove(preview_retry);
    preview_retry = preview_attempts = 0;
    if (address && preview_view && !strcmp(address, "back")) { webkit_web_view_go_back(preview_view); return; }
    if (address && preview_view && !strcmp(address, "forward")) { webkit_web_view_go_forward(preview_view); return; }
    if (address && preview_view && !strcmp(address, "reload")) { webkit_web_view_reload(preview_view); return; }
    if (address && (!strcmp(address, "back") || !strcmp(address, "forward") || !strcmp(address, "reload"))) return;
    bool web = address && (g_str_has_prefix(address, "http://") || g_str_has_prefix(address, "https://"));
    if (preview_view && web) {
        g_free(preview_address);
        preview_address = g_steal_pointer(&address);
        if (!g_strcmp0(webkit_web_view_get_uri(preview_view), preview_address))
            webkit_web_view_reload_bypass_cache(preview_view);
        else
            webkit_web_view_load_uri(preview_view, preview_address);
        return;
    }

    g_clear_pointer(&preview_address, g_free);
    if (preview_view) {
        gtk_widget_destroy(GTK_WIDGET(preview_view));
        preview_view = NULL;
    }
    gtk_widget_hide(preview_box);
    if (!length) return;
    if (!web) {
        const char *message = "Enter an address that starts with http:// or https://.";
        event("hostError", "", message, strlen(message));
        return;
    }
    preview_view = WEBKIT_WEB_VIEW(g_object_new(WEBKIT_TYPE_WEB_VIEW, "web-context", browser_context(), NULL));
    preview_address = g_steal_pointer(&address);
    if (agent_tab) {
        WebKitUserScript *script = webkit_user_script_new(capture_logs, WEBKIT_USER_CONTENT_INJECT_TOP_FRAME,
            WEBKIT_USER_SCRIPT_INJECT_AT_DOCUMENT_START, NULL, NULL);
        webkit_user_content_manager_add_script(webkit_web_view_get_user_content_manager(preview_view), script);
        webkit_user_script_unref(script);
    }
    g_signal_connect(preview_view, "create", G_CALLBACK(popup), NULL);
    g_signal_connect(preview_view, "notify::uri", G_CALLBACK(preview_moved), NULL);
    g_signal_connect(preview_view, "decide-policy", G_CALLBACK(navigation), NULL);
    g_signal_connect(preview_view, "load-failed", G_CALLBACK(preview_failed), NULL);
    g_signal_connect(preview_view, "load-changed", G_CALLBACK(preview_progress), NULL);
    g_signal_connect(preview_view, "permission-request", G_CALLBACK(permission), NULL);
    gtk_box_pack_start(GTK_BOX(preview_box), GTK_WIDGET(preview_view), TRUE, TRUE, 0);
    gtk_widget_show(GTK_WIDGET(preview_view));
    if (!framed) {
        gtk_widget_show(preview_box);
        gtk_paned_set_position(GTK_PANED(layout), gtk_widget_get_allocated_width(layout) * 55 / 100);
    } else if (frame_shown) gtk_widget_show(preview_box);
    webkit_web_view_load_uri(preview_view, preview_address);
}

/* The rebuilt interface gives the preview a rectangle of its page, "x,y,width,height"; no width hides it.
 * The preview stays a view of its own without the bridge, it only lies on top. */
void bw_frame(const char *rect, size_t length) {
    if (ssh_backend) return;
    if (closed || !stack) return;
    g_autofree char *value = copy_text(rect, length);
    int x = 0, y = 0, width = 0, height = 0;
    if (sscanf(value, "%d,%d,%d,%d", &x, &y, &width, &height) != 4) width = height = 0;
    if (!framed) {
        framed = true;
        g_object_ref(preview_box);
        gtk_container_remove(GTK_CONTAINER(layout), preview_box);
        gtk_overlay_add_overlay(GTK_OVERLAY(stack), preview_box);
        g_object_unref(preview_box);
        gtk_widget_set_halign(preview_box, GTK_ALIGN_START);
        gtk_widget_set_valign(preview_box, GTK_ALIGN_START);
    }
    frame_shown = width > 0 && height > 0 && x >= 0 && y >= 0;
    if (!frame_shown) { gtk_widget_hide(preview_box); return; }
    gtk_widget_set_margin_start(preview_box, x);
    gtk_widget_set_margin_top(preview_box, y);
    gtk_widget_set_size_request(preview_box, width, height);
    if (preview_view) gtk_widget_show(preview_box);
}


static cairo_status_t png_chunk(void *buffer, const unsigned char *bytes, unsigned length) {
    g_byte_array_append(buffer, bytes, length);
    return CAIRO_STATUS_SUCCESS;
}

// Only the desktop shell receives these pixels. Never broadcast them to remote clients.
static bool capturing;
static void viewport_done(GObject *view, GAsyncResult *result, gpointer data) {
    capturing = false;
    cairo_surface_t *surface = webkit_web_view_get_snapshot_finish(WEBKIT_WEB_VIEW(view), result, NULL);
    g_autoptr(GByteArray) png = g_byte_array_new();
    if (surface) {
        if (GPOINTER_TO_UINT(data) == browser_epoch && WEBKIT_WEB_VIEW(view) == preview_view &&
            cairo_surface_write_to_png_stream(surface, png_chunk, png) != CAIRO_STATUS_SUCCESS)
            g_byte_array_set_size(png, 0);
        cairo_surface_destroy(surface);
    }
    if (closed || !shell_view) return;
    g_autofree char *encoded = png->len ? g_base64_encode(png->data, png->len) : g_strdup("");
    g_autofree char *script = g_strdup_printf("window.viewportReady?.('%s')", encoded);
    webkit_web_view_evaluate_javascript(shell_view, script, -1, NULL, NULL, NULL, NULL, NULL);
}

static void capture_viewport(void) {
    if (capturing) return;
    if (!preview_view || !frame_shown) {
        webkit_web_view_evaluate_javascript(shell_view, "window.viewportReady?.('')", -1, NULL, NULL, NULL, NULL, NULL);
        return;
    }
    capturing = true;
    webkit_web_view_get_snapshot(preview_view, WEBKIT_SNAPSHOT_REGION_VISIBLE, WEBKIT_SNAPSHOT_OPTIONS_NONE,
                                 NULL, viewport_done, GUINT_TO_POINTER(browser_epoch));
}

static void snapshot_done(GObject *view, GAsyncResult *result, gpointer data) {
    g_autoptr(GError) error = NULL;
    cairo_surface_t *surface = webkit_web_view_get_snapshot_finish(WEBKIT_WEB_VIEW(view), result, &error);
    if (!surface) { answer(data, false, error ? error->message : "Snapshot unavailable."); return; }
    g_autoptr(GByteArray) png = g_byte_array_new();
    cairo_status_t status = cairo_surface_write_to_png_stream(surface, png_chunk, png);
    cairo_surface_destroy(surface);
    if (status != CAIRO_STATUS_SUCCESS) { answer(data, false, cairo_status_to_string(status)); return; }
    g_autofree char *encoded = g_base64_encode(png->data, png->len);
    answer(data, true, encoded);
}

static void scripted(GObject *view, GAsyncResult *result, gpointer data) {
    g_autoptr(GError) error = NULL;
    g_autoptr(JSCValue) value = webkit_web_view_call_async_javascript_function_finish(WEBKIT_WEB_VIEW(view), result, &error);
    g_autofree char *text = value ? jsc_value_to_string(value) : NULL;
    answer(data, text != NULL, text ? text : error ? error->message : "The page did not answer.");
}

/* Runs apart from the page's own scripts; arguments are passed as values, never pasted into the code. */
static WebKitWebView *agent_view(void) {
    return agent_tab ? preview_view : parked;
}

static void read_agent_page(Request *request, const char *body) {
    webkit_web_view_call_async_javascript_function(agent_view(), body, -1, NULL, "vein-agent", NULL, NULL, scripted, request);
}

static gboolean when_loaded(gpointer data) {
    Request *request = data;
    if (request->epoch != browser_epoch || !agent_view()) { answer(request, false, "The page was closed."); return G_SOURCE_REMOVE; }
    request->waited++;
    if (request->waited < 3 || (webkit_web_view_is_loading(agent_view()) && request->waited < 100)) return G_SOURCE_CONTINUE;
    read_agent_page(request, READ_PAGE);
    return G_SOURCE_REMOVE;
}

static void acted(GObject *view, GAsyncResult *result, gpointer data) {
    g_autoptr(GError) error = NULL;
    g_autoptr(JSCValue) value = webkit_web_view_call_async_javascript_function_finish(WEBKIT_WEB_VIEW(view), result, &error);
    g_autofree char *problem = value ? jsc_value_to_string(value) : NULL;
    if (!problem || *problem) { answer(data, false, problem ? problem : error ? error->message : "The page did not answer."); return; }
    g_timeout_add(200, when_loaded, data);
}

static void asked(GObject *source, GAsyncResult *result, gpointer data) {
    Request *request = data;
    gsize line_len = 0;
    g_autofree char *line = g_data_input_stream_read_line_finish(G_DATA_INPUT_STREAM(source), result, &line_len, NULL);
    g_autoptr(JsonParser) parser = json_parser_new();
    if (!line || line_len >= MAX_EVENT / 2 || !json_parser_load_from_data(parser, line, (gssize)line_len, NULL) ||
        !JSON_NODE_HOLDS_OBJECT(json_parser_get_root(parser))) {
        answer(request, false, "Unreadable request.");
        return;
    }
    JsonObject *object = json_node_get_object(json_parser_get_root(parser));
    const char *op = json_str_member(object, "op", "");
    if (!browser_allowed || halted || request->epoch != browser_epoch) { answer(request, false, "Agent browsing stopped."); return; }
    switch_browser(true);
    event("webWatch", "", op, strlen(op));
    if (!strcmp(op, "open")) {
        const char *url = json_str_member(object, "url", "");
        if (!g_str_has_prefix(url, "http://") && !g_str_has_prefix(url, "https://")) {
            answer(request, false, "Only http and https addresses can be opened.");
            return;
        }
        // Without the interface's rectangle the page would open beside the app; it stays hidden until the tab is shown.
        if (!framed) bw_frame("", 0);
        bw_preview(url, strlen(url));
        g_timeout_add(200, when_loaded, request);
        return;
    }
    if (!preview_view) { answer(request, false, "No page is open. Use open first."); return; }
    if (!strcmp(op, "screenshot")) {
        webkit_web_view_get_snapshot(preview_view, WEBKIT_SNAPSHOT_REGION_VISIBLE, WEBKIT_SNAPSHOT_OPTIONS_NONE,
                                     NULL, snapshot_done, request);
        return;
    }
    if (!strcmp(op, "console")) {
        webkit_web_view_call_async_javascript_function(preview_view,
            "return window.__veinLogs?.join('\\n').slice(-16000)||'No console messages.'",
            -1, NULL, NULL, NULL, NULL, scripted, request);
        return;
    }
    if (!strcmp(op, "read")) { read_agent_page(request, READ_PAGE); return; }
    if (!strcmp(op, "back")) {
        webkit_web_view_go_back(preview_view);
        g_timeout_add(200, when_loaded, request);
        return;
    }
    if (strcmp(op, "click") && strcmp(op, "type")) { answer(request, false, "Unknown request."); return; }
    GVariantDict arguments;
    g_variant_dict_init(&arguments, NULL);
    g_variant_dict_insert(&arguments, "ref", "i", (gint32)json_object_get_int_member_with_default(object, "ref", -1));
    g_variant_dict_insert(&arguments, "text", "s", json_str_member(object, "text", ""));
    g_variant_dict_insert(&arguments, "submit", "i", (gint32)json_object_get_boolean_member_with_default(object, "submit", FALSE));
    g_variant_dict_insert(&arguments, "typing", "i", (gint32)!strcmp(op, "type"));
    webkit_web_view_call_async_javascript_function(preview_view,
        ACTION_SCRIPT,
        -1, g_variant_dict_end(&arguments), "vein-agent", NULL, NULL, acted, request);
}

#include "browser-socket.inc"

static bool start_artery_picker(bool folder, bool multiple, const char *title) {
    if (artery_picker) return false;
    g_autofree char *launcher = g_build_filename(g_get_home_dir(), ".local", "bin", "artery", NULL);
    g_autofree char *marker = g_build_filename(g_get_user_data_dir(), "artery", "picker-v1", NULL);
    if (!g_file_test(marker, G_FILE_TEST_IS_REGULAR)) return false;
    const char *argv[] = { launcher, folder ? "--pick-folder" : "--pick-file", g_get_home_dir(),
                           title, "Choose", "", multiple ? "1" : "0", NULL };
    artery_picker = g_subprocess_newv(argv, G_SUBPROCESS_FLAGS_STDOUT_PIPE, NULL);
    return artery_picker != NULL;
}

static void webkit_choose_gtk(WebKitFileChooserRequest *request) {
    GtkWidget *dialog = gtk_file_chooser_dialog_new(
        "Attach files", GTK_WINDOW(window), GTK_FILE_CHOOSER_ACTION_OPEN,
        "Cancel", GTK_RESPONSE_CANCEL, "Open", GTK_RESPONSE_ACCEPT, NULL);
    GtkFileChooser *picker = GTK_FILE_CHOOSER(dialog);
    gtk_file_chooser_set_select_multiple(picker, webkit_file_chooser_request_get_select_multiple(request));
    GtkFileFilter *filter = webkit_file_chooser_request_get_mime_types_filter(request);
    if (filter) gtk_file_chooser_add_filter(picker, filter);
    if (gtk_dialog_run(GTK_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT) {
        GSList *paths = gtk_file_chooser_get_filenames(picker);
        g_autoptr(GPtrArray) files = g_ptr_array_new();
        for (GSList *entry = paths; entry; entry = entry->next) g_ptr_array_add(files, entry->data);
        g_ptr_array_add(files, NULL);
        webkit_file_chooser_request_select_files(request, (const gchar *const *)files->pdata);
        g_slist_free_full(paths, g_free);
    } else {
        webkit_file_chooser_request_cancel(request);
    }
    gtk_widget_destroy(dialog);
}

static void webkit_artery_chosen(GObject *source, GAsyncResult *result, gpointer data) {
    g_autoptr(WebKitFileChooserRequest) request = data;
    GSubprocess *process = G_SUBPROCESS(source);
    g_autoptr(GBytes) output = NULL;
    bool ok = g_subprocess_communicate_finish(process, result, &output, NULL, NULL);
    g_clear_object(&artery_picker);
    if (closed) return;
    if (ok && g_subprocess_get_successful(process)) {
        gsize size = 0;
        const char *bytes = g_bytes_get_data(output, &size);
        g_autoptr(GPtrArray) files = g_ptr_array_new();
        while (size) {
            const char *end = memchr(bytes, 0, size);
            if (!end || end == bytes || !g_path_is_absolute(bytes) || !g_utf8_validate(bytes, end - bytes, NULL))
                break;
            g_ptr_array_add(files, (gpointer)bytes);
            size -= (gsize)(end - bytes) + 1;
            bytes = end + 1;
        }
        if (!size && files->len) {
            g_ptr_array_add(files, NULL);
            webkit_file_chooser_request_select_files(request, (const gchar *const *)files->pdata);
            return;
        }
    }
    if (ok && g_subprocess_get_if_exited(process) && g_subprocess_get_exit_status(process) == 1) {
        webkit_file_chooser_request_cancel(request);
        return;
    }
    webkit_choose_gtk(request);
}

static gboolean webkit_choose_files(WebKitWebView *view, WebKitFileChooserRequest *request, gpointer data) {
    (void)view;
    (void)data;
    if (artery_picker) {
        webkit_file_chooser_request_cancel(request);
    } else if (start_artery_picker(false, webkit_file_chooser_request_get_select_multiple(request), "Choose files")) {
        g_subprocess_communicate_async(artery_picker, NULL, NULL, webkit_artery_chosen, g_object_ref(request));
    } else {
        webkit_choose_gtk(request);
    }
    return TRUE;
}

static void choose_gtk(const char *key) {
    bool folder = strcmp(key, "skillFile") != 0 && strcmp(key, "soulFile") != 0;
    const char *title = strcmp(key, "soulFile") == 0 ? "Choose SOUL.md" : (folder ? "Choose a folder" : "Choose SKILL.md");
    GtkWidget *picker = gtk_file_chooser_dialog_new(
        title,
        GTK_WINDOW(window), folder ? GTK_FILE_CHOOSER_ACTION_SELECT_FOLDER : GTK_FILE_CHOOSER_ACTION_OPEN,
        "Cancel", GTK_RESPONSE_CANCEL, "Choose", GTK_RESPONSE_ACCEPT, NULL);
    if (gtk_dialog_run(GTK_DIALOG(picker)) == GTK_RESPONSE_ACCEPT) {
        g_autofree char *path = gtk_file_chooser_get_filename(GTK_FILE_CHOOSER(picker));
        if (path) event("chosen", key, path, strlen(path));
    }
    gtk_widget_destroy(picker);
}

static void artery_chosen(GObject *source, GAsyncResult *result, gpointer data) {
    GSubprocess *process = G_SUBPROCESS(source);
    g_autofree char *key = data;
    g_autoptr(GBytes) output = NULL;
    bool ok = g_subprocess_communicate_finish(process, result, &output, NULL, NULL);
    g_clear_object(&artery_picker);
    if (closed) return;
    if (ok && g_subprocess_get_successful(process)) {
        gsize size = 0;
        const char *path = g_bytes_get_data(output, &size);
        if (size > 1 && path[size - 1] == '\0' && !memchr(path, '\0', size - 1) &&
            g_path_is_absolute(path) && g_utf8_validate(path, size - 1, NULL)) {
            event("chosen", key, path, size - 1);
            return;
        }
    }
    if (ok && g_subprocess_get_if_exited(process) && g_subprocess_get_exit_status(process) == 1) return;
    choose_gtk(key);
}

void bw_choose(const char *purpose, size_t length) {
    if (ssh_backend) return;
    if (artery_picker) return;
    g_autofree char *key = copy_text(purpose, length);
    bool folder = strcmp(key, "skillFile") != 0 && strcmp(key, "soulFile") != 0;
    const char *title = strcmp(key, "soulFile") == 0 ? "Choose SOUL.md" : (folder ? "Choose a folder" : "Choose SKILL.md");
    if (start_artery_picker(folder, false, title)) {
        g_subprocess_communicate_async(artery_picker, NULL, NULL, artery_chosen, g_steal_pointer(&key));
        return;
    }
    choose_gtk(key);
}

#else
#include "macos/desktop.inc"
#endif
#include "ssh-picker.inc"
#include "provider-lines.inc"
static void deliver(Child *child, int fd, const char *data, size_t length) {
    if (child->terminal) {
        g_autofree char *encoded = g_base64_encode((const guchar *)data, length);
        event("terminalData", child->key, encoded, strlen(encoded));
    } else if (child->lines && fd == child->output) {
        provider_bytes(child, data, length);
    } else {
        const char *op = child->lines ? "childError" : "childLog";
        event(op, child->key, data, length);
    }
}

static gboolean read_child(gint fd, GIOCondition condition, gpointer data) {
    Child *child = data;
    // Cap per-callback reads to 64 KB so verbose children cannot starve the GTK main loop,
    // and coalesce non-line output into a single IPC event per wakeup.
    char buffer[65536];
    size_t total = 0;
    bool eof = false;
    for (unsigned i = 0; i < 8 && total < sizeof buffer; ++i) {
        ssize_t size = read(fd, buffer + total, sizeof buffer - total);
        if (size > 0) {
            total += (size_t)size;
            continue;
        }
        if (size < 0 && errno == EINTR) continue;
        if (size < 0 && errno == EAGAIN && !(condition & (G_IO_HUP | G_IO_ERR))) break;
        eof = true;
        break;
    }
    if (total > 0) deliver(child, fd, buffer, total);
    if (eof) {
        if (child->lines && fd == child->output && child->line->len) {
            provider_line(child);
            g_string_truncate(child->line, 0);
        }
        if (fd == child->output) child->output_id = 0;
        else child->error_id = 0;
        return FALSE;
    }
    return TRUE;
}

static gboolean flush_child(gint fd, GIOCondition condition, gpointer data) {
    Child *child = data;
    bool failed = (condition & (G_IO_HUP | G_IO_ERR)) != 0;
    while (!failed && child->pending_pos < child->pending->len) {
        size_t remain = child->pending->len - child->pending_pos;
        ssize_t size = write(fd, child->pending->data + child->pending_pos, remain);
        if (size > 0) {
            child->pending_pos += (size_t)size;
            if (child->pending_pos == child->pending->len) {
                g_byte_array_set_size(child->pending, 0);
                child->pending_pos = 0;
            } else if (child->pending_pos > 65536) {
                g_byte_array_remove_range(child->pending, 0, (guint)child->pending_pos);
                child->pending_pos = 0;
            }
        } else if (size < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            return TRUE;
        } else if (size < 0 && errno == EINTR) {
            continue;
        } else {
            failed = true;
            break;
        }
    }
    child->input_id = 0;
    if (failed) {
        g_byte_array_set_size(child->pending, 0);
        child->pending_pos = 0;
        if (!child->terminal && child->input >= 0) {
            close(child->input);
            child->input = -1;
        }
        return FALSE;
    }
    if (child->close_input && child->input >= 0) { close(child->input); child->input = -1; }
    return FALSE;
}

static void free_child(Child *child) {
    if (child->input_id) g_source_remove(child->input_id);
    if (child->output_id) g_source_remove(child->output_id);
    if (child->error_id) g_source_remove(child->error_id);
    if (child->child_id) g_source_remove(child->child_id);
    if (child->stop_id) g_source_remove(child->stop_id);
    if (child->input >= 0) close(child->input);
    if (child->output >= 0 && child->output != child->input) close(child->output);
    if (child->error >= 0) close(child->error);
    g_string_free(child->line, TRUE);
    g_byte_array_unref(child->pending);
    g_free(child->key);
    g_free(child);
}

static void child_ended(GPid pid, gint status, gpointer data) {
    Child *child = data;
    if (child->output_id) {
        g_source_remove(child->output_id);
        child->output_id = 0;
        for (unsigned i = 0; i < 16 && read_child(child->output, G_IO_HUP, child); ++i) {}
    }
    if (child->lines && child->line->len > 0) {
        event("childLine", child->key, child->line->str, child->line->len);
        g_string_truncate(child->line, 0);
    }
    if (child->error_id) {
        g_source_remove(child->error_id);
        child->error_id = 0;
        for (unsigned i = 0; i < 16 && read_child(child->error, G_IO_HUP, child); ++i) {}
    }
    g_autofree char *code = g_strdup_printf("%d", WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status));
    event("childExit", child->key, code, strlen(code));
    g_hash_table_remove(children, child->key);
    child->child_id = 0;
    free_child(child);
    g_spawn_close_pid(pid);
}

static void child_setup(gpointer unused) {
    (void)unused;
    signal(SIGPIPE, SIG_DFL);
#ifndef __APPLE__
    prctl(PR_SET_PDEATHSIG, SIGTERM);
#endif
    setsid();
}

static void nonblocking(int fd) {
    if (fd < 0) return;
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
    fcntl(fd, F_SETFD, FD_CLOEXEC);
}

int32_t bw_start(const char *payload, size_t length) {
    g_autoptr(JsonParser) parser = json_parser_new();
    if (!json_parser_load_from_data(parser, payload, length, NULL)) return 0;
    JsonNode *root = json_parser_get_root(parser);
    if (!root || !JSON_NODE_HOLDS_OBJECT(root)) return 0;
    JsonObject *spec = json_node_get_object(root);
    const char *key = json_str_member(spec, "key", NULL);
    const char *cwd = json_str_member(spec, "cwd", NULL);
    const char *mode = json_str_member(spec, "mode", NULL);
    JsonNode *args_node = json_object_get_member(spec, "args");
    if (!key || !cwd || !mode || !args_node || !JSON_NODE_HOLDS_ARRAY(args_node) || g_hash_table_contains(children, key)) return 0;
    JsonArray *args = json_node_get_array(args_node);
    guint argc = json_array_get_length(args);
    if (!argc) return 0;
    g_auto(GStrv) argv = g_new0(char *, argc + 1);
    for (guint i = 0; i < argc; ++i) {
        JsonNode *el = json_array_get_element(args, i);
        if (!el || !JSON_NODE_HOLDS_VALUE(el) || json_node_get_value_type(el) != G_TYPE_STRING) return 0;
        const char *arg = json_node_get_string(el);
        if (!arg) return 0;
        argv[i] = g_strdup(arg);
    }
#ifdef __APPLE__
    if (!strcmp(argv[0], "/proc/self/exe")) {
        g_free(argv[0]);
        argv[0] = g_strdup(NSBundle.mainBundle.executablePath.fileSystemRepresentation);
    }
#endif
    Child *child = g_new0(Child, 1);
    child->key = g_strdup(key);
    child->input = child->output = child->error = -1;
    child->terminal = !strcmp(mode, "pty");
    child->lines = !strcmp(mode, "lines");
    child->line = g_string_new(NULL);
    child->pending = g_byte_array_new();
    g_autoptr(GError) error = NULL;
    int saved_errno = 0;
    if (child->terminal) {
        struct winsize size = {.ws_row = 24, .ws_col = 80};
        g_auto(GStrv) environment = g_get_environ();
        environment = g_environ_setenv(g_steal_pointer(&environment), "TERM", "xterm-256color", TRUE);
        child->pid = forkpty(&child->output, NULL, NULL, &size);
        if (child->pid < 0) saved_errno = errno;
        if (!child->pid) {
            signal(SIGPIPE, SIG_DFL);
#ifndef __APPLE__
            prctl(PR_SET_PDEATHSIG, SIGTERM);
#endif
            if (chdir(cwd) != 0) _exit(126);
            execve(argv[0], argv, environment);
            _exit(127);
        }
        if (child->pid > 0) child->input = child->output;
    } else {
        if (!g_spawn_async_with_pipes(cwd, argv, NULL, G_SPAWN_SEARCH_PATH | G_SPAWN_DO_NOT_REAP_CHILD,
                                     child_setup, NULL, &child->pid, &child->input, &child->output, &child->error, &error)) {
            saved_errno = errno;
            child->pid = 0;
        }
    }
    if (child->pid <= 0) {
        const char *message = error ? error->message : strerror(saved_errno);
        event("hostError", key, message, strlen(message));
        free_child(child);
        return 0;
    }
    nonblocking(child->input);
    nonblocking(child->output);
    nonblocking(child->error);
    child->output_id = g_unix_fd_add(child->output, G_IO_IN | G_IO_HUP | G_IO_ERR, read_child, child);
    if (child->error >= 0) child->error_id = g_unix_fd_add(child->error, G_IO_IN | G_IO_HUP | G_IO_ERR, read_child, child);
    child->child_id = g_child_watch_add(child->pid, child_ended, child);
    g_hash_table_insert(children, child->key, child);
    return 1;
}

int32_t bw_write(const char *key, size_t key_length, const char *data, size_t length) {
    g_autofree char *name = copy_text(key, key_length);
    Child *child = g_hash_table_lookup(children, name);
    if (!child || child->input < 0 || length > MAX_TX - (child->pending->len - child->pending_pos)) return 0;
    g_byte_array_append(child->pending, (const guchar *)data, length);
    if (!child->input_id) {
        if (flush_child(child->input, 0, child))
            child->input_id = g_unix_fd_add(child->input, G_IO_OUT | G_IO_HUP | G_IO_ERR, flush_child, child);
        else if (!child->terminal && child->input < 0 && !child->close_input)
            return 0;
    }
    return 1;
}

void bw_resize(const char *key, size_t length, int32_t rows, int32_t cols) {
    g_autofree char *name = copy_text(key, length);
    Child *child = g_hash_table_lookup(children, name);
    if (child && child->terminal && rows > 0 && rows <= 500 && cols > 0 && cols <= 1000) {
        struct winsize size = {.ws_row = rows, .ws_col = cols};
        ioctl(child->input, TIOCSWINSZ, &size);
    }
}

static gboolean force_stop(gpointer data) {
    Child *child = data;
    child->stop_id = 0;
    if (kill(-child->pid, SIGKILL) < 0 && errno == ESRCH) kill(child->pid, SIGKILL);
    return FALSE;
}

void bw_stop(const char *key, size_t length) {
    g_autofree char *name = copy_text(key, length);
    Child *child = g_hash_table_lookup(children, name);
    if (child && !child->stop_id) {
        if (kill(-child->pid, SIGTERM) < 0 && errno == ESRCH) kill(child->pid, SIGTERM);
        child->stop_id = g_timeout_add(1500, force_stop, child);
    }
}

// Walk the resolved project path without following links if a directory changes.
int64_t bw_image_data(const char *path, size_t length, char *out, size_t capacity) {
    g_autofree char *full = copy_text(path, length);
    if (*full != '/' || strlen(full) != length) return -1;
    g_auto(GStrv) parts = g_strsplit(full + 1, "/", -1);
    int fd = open("/", O_DIRECTORY | O_CLOEXEC);
    for (size_t i = 0; fd >= 0 && parts[i]; i++) {
        const char *name = parts[i];
        if (!*name || !strcmp(name, "..") || !strcmp(name, ".git")) { close(fd); return -1; }
        int next = openat(fd, name, O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC |
                          (parts[i+1] ? O_DIRECTORY : 0));
        close(fd);
        fd = next;
    }
    if (fd < 0) return -1;
    struct stat st;
    if (fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size <= 0 ||
        st.st_size > 8 * 1024 * 1024 || 4 * (((size_t)st.st_size + 2) / 3) + 1 > capacity) {
        close(fd);
        return -1;
    }
    g_autofree guchar *bytes = g_malloc(st.st_size);
    size_t used = 0;
    while (used < (size_t)st.st_size) {
        ssize_t n = read(fd, bytes + used, st.st_size - used);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) { close(fd); return -1; }
        used += (size_t)n;
    }
    close(fd);
    int state = 0, save = 0;
    size_t written = g_base64_encode_step(bytes, used, FALSE, out, &state, &save);
    return written + g_base64_encode_close(FALSE, out + written, &state, &save);
}

int64_t bw_resolve(const char *path, size_t length, char *out, size_t capacity) {
    g_autofree char *name = copy_text(path, length);
    if (strlen(name) != length) return -1;
    char *resolved = realpath(name, NULL);
    if (!resolved) return -1;
    size_t size = strlen(resolved);
    if (size <= capacity) memcpy(out, resolved, size);
    free(resolved);
    return size <= capacity ? (int64_t)size : -1;
}

int32_t bw_kind(const char *path, size_t length) {
    g_autofree char *name = copy_text(path, length);
    struct stat status;
    if (strlen(name) != length || lstat(name, &status)) return 0;
    if (S_ISDIR(status.st_mode)) return 1;
    if (S_ISREG(status.st_mode)) return 2;
    return 3;
}

void bw_shutdown(void) {
    closed = true;
    browser_epoch++;
#ifndef __APPLE__
    if (artery_picker) {
        g_subprocess_force_exit(artery_picker);
        g_clear_object(&artery_picker);
    }
#endif
    if (agent_service) {
        g_socket_service_stop(agent_service);
        g_clear_object(&agent_service);
    }
    if (!children) return;
#ifdef __APPLE__
    if (!ssh_backend) stop_dictation();
#endif
    web_stop();
    g_clear_pointer(&view_directory, g_free);
    GHashTableIter iterator;
    gpointer value;
    g_hash_table_iter_init(&iterator, children);
    while (g_hash_table_iter_next(&iterator, NULL, &value)) {
        Child *child = value;
        kill(-child->pid, SIGKILL);
        kill(child->pid, SIGKILL);
        int status;
        while (waitpid(child->pid, &status, 0) < 0 && errno == EINTR) {}
        g_hash_table_iter_remove(&iterator);
        free_child(child);
    }
    g_clear_pointer(&children, g_hash_table_unref);
    if (ssh_backend) {
        g_clear_handle_id(&ssh_expiry, g_source_remove);
        g_clear_handle_id(&ssh_read_id, g_source_remove);
        g_clear_handle_id(&ssh_accept_id, g_source_remove);
        g_clear_handle_id(&ssh_sigterm_id, g_source_remove);
        g_clear_handle_id(&ssh_sigint_id, g_source_remove);
        if (ssh_socket_path) {
            unlink(ssh_socket_path);
            g_clear_pointer(&ssh_socket_path, g_free);
        }
        if (ssh_peer >= 0) { close(ssh_peer); ssh_peer = -1; }
        if (ssh_listener >= 0) { close(ssh_listener); ssh_listener = -1; }
        if (ssh_input) { g_string_free(ssh_input, TRUE); ssh_input = NULL; }
    }
    if (state_lock >= 0) { close(state_lock); state_lock = -1; }
    g_queue_clear_full(&events, g_free);
    g_clear_handle_id(&tick_id, g_source_remove);
    g_clear_handle_id(&sigterm_id, g_source_remove);
    g_clear_handle_id(&sigint_id, g_source_remove);
#ifndef __APPLE__
    g_clear_handle_id(&close_timeout_id, g_source_remove);
    g_clear_handle_id(&preview_retry, g_source_remove);
    if (window) { gtk_widget_destroy(window); window = NULL; shell_view = preview_view = parked = NULL; }
    g_clear_pointer(&shell_uri, g_free);
    g_clear_pointer(&artifact_uri, g_free);
    g_clear_pointer(&preview_address, g_free);
    g_clear_pointer(&assets_directory, g_free);
#endif
}

int64_t bw_temp(const char *parent, size_t length, char *out, size_t capacity) {
    g_autofree char *folder = copy_text(parent, length);
    if (strlen(folder) != length) return -1;
    g_autofree char *stage = g_build_filename(folder, ".workbench-XXXXXX", NULL);
    if (!g_mkdtemp(stage)) return -1;
    size_t size = strlen(stage);
    if (size > capacity) {
        rmdir(stage);
        return -1;
    }
    memcpy(out, stage, size);
    return size;
}

int32_t bw_publish(const char *stage, size_t stage_length, const char *target, size_t target_length) {
    g_autofree char *source_name = copy_text(stage, stage_length);
    g_autofree char *target_name = copy_text(target, target_length);
    if (strlen(source_name) != stage_length || strlen(target_name) != target_length) return 0;
    return renameat2(AT_FDCWD, source_name, AT_FDCWD, target_name, RENAME_NOREPLACE) == 0;
}

void bw_end_input(const char *key, size_t length) {
    g_autofree char *name = copy_text(key, length);
    Child *child = g_hash_table_lookup(children, name);
    if (!child || child->terminal || child->input < 0) return;
    if (child->input_id) child->close_input = true;
    else {
        close(child->input);
        child->input = -1;
    }
}

void bw_quit(void) { closed = true; }

/* The rebuilt interface draws its own title bar and sends what happens on it. */
#ifndef __APPLE__
void bw_window(const char *action, size_t length) {
    if (ssh_backend) return;
    if (closed || !window) return;
    g_autofree char *name = copy_text(action, length);
    GtkWindow *top = GTK_WINDOW(window);
    if (!strcmp(name, "bar")) gtk_window_set_decorated(top, FALSE);
    else if (!strcmp(name, "size")) {
        if (gtk_window_is_maximized(top)) gtk_window_unmaximize(top); else gtk_window_maximize(top);
    } else if (!strcmp(name, "move")) {
        GdkWindow *surface = gtk_widget_get_window(window);
        GdkSeat *seat = gdk_display_get_default_seat(gtk_widget_get_display(window));
        GdkDevice *pointer = seat ? gdk_seat_get_pointer(seat) : NULL;
        if (!surface || !pointer) return;
        int x = 0, y = 0;
        GdkModifierType held = 0;
        gdk_window_get_device_position(surface, pointer, NULL, NULL, &held);
        gdk_device_get_position(pointer, NULL, &x, &y);
        if (held & GDK_BUTTON1_MASK) gtk_window_begin_move_drag(top, GDK_BUTTON_PRIMARY, x, y, GDK_CURRENT_TIME);
    }
}

void bw_copy(const char *text, size_t length) {
    if (ssh_backend) return;
    if (closed) return;
    g_autofree char *value = g_utf8_make_valid(text ? text : "", length);
    GtkClipboard *clipboard = gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    if (clipboard) gtk_clipboard_set_text(clipboard, value, -1);
}


#endif
// One holder per file. The kernel ends the lock with its process, also after a crash. -1: someone else has it.
int32_t bw_lock(const char *path, size_t length) {
    g_autofree char *file = copy_text(path, length);
    if (strlen(file) != length) return -1;
    int lock = open(file, O_NOFOLLOW | O_CLOEXEC | O_CREAT | O_RDWR, 0600);
    if (lock < 0 || flock(lock, LOCK_EX | LOCK_NB) == 0) return lock;
    close(lock);
    return -1;
}

void bw_unlock(int32_t lock) {
    if (lock >= 0) close(lock);
}

int32_t bw_lock_state(const char *path, size_t length) {
    g_autofree char *folder = copy_text(path, length);
    if (strlen(folder) != length) return 0;
    g_autofree char *file = g_build_filename(folder, "workspace.lock", NULL);
    // An overnight pass holds it for the moment it takes to save a result.
    for (int tries = 0; tries < 20; tries++) {
        state_lock = bw_lock(file, strlen(file));
        if (state_lock >= 0) return 1;
        g_usleep(50000);
    }
    return 0;
}

int64_t bw_read_tail(const char *path, size_t length, char *out, size_t capacity) {
    if (!path || !out || capacity == 0) return -1;
    g_autofree char *target = copy_text(path, length);
    if (strlen(target) != length) return -1;
    int fd = open(target, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -1;
    struct stat st;
    if (fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) {
        close(fd);
        return -1;
    }
    off_t size = st.st_size;
    off_t start = (size > (off_t)capacity) ? (size - (off_t)capacity) : 0;
    if (start > 0 && lseek(fd, start, SEEK_SET) < 0) {
        close(fd);
        return -1;
    }
    size_t want = (size > (off_t)capacity) ? capacity : (size_t)size;
    size_t got = 0;
    while (got < want) {
        ssize_t n = read(fd, out + got, want - got);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) break;
        got += (size_t)n;
    }
    close(fd);
    if (start > 0 && got > 0) {
        char *nl = memchr(out, '\n', got);
        if (nl) {
            size_t skip = (size_t)(nl - out) + 1;
            got -= skip;
            memmove(out, nl + 1, got);
        }
    }
    return (int64_t)got;
}

// mode: 1 replace, 2 recreate, 3 remove. Negative modes only preflight.
// Walk from the open root, refusing symlinks, special files and hard links.
int32_t bw_restore(const char *root, size_t rn, const char *path, size_t pn,
                   const char *expected, size_t en, const char *original, size_t on,
                   int32_t mode) {
    g_autofree char *base = copy_text(root, rn);
    g_autofree char *relative = copy_text(path, pn);
    if (!rn || !pn || strlen(base) != rn || strlen(relative) != pn ||
        base[0] != '/' || en > 384000 || on > 384000 || mode < -3 || mode > 3 || !mode) return -1;
    g_auto(GStrv) parts = g_strsplit(relative, "/", -1);
    int dir = open("/", O_DIRECTORY | O_CLOEXEC);
    int fd = -1, tmp = -1, result = -1;
    char *name = NULL;
    g_autofree char *stage = NULL;
    g_auto(GStrv) roots = g_strsplit(base + 1, "/", -1);
    for (int pass = 0; pass < 2; pass++) {
        char **items = pass ? parts : roots;
        for (size_t i = 0; items[i]; i++) {
            name = items[i];
            if (!*name || !strcmp(name, ".") || !strcmp(name, "..") || !strcmp(name, ".git")) goto done;
            if (pass && !items[i+1]) break;
            int next = openat(dir, name, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
            if (next < 0) goto done;
            close(dir);
            dir = next;
        }
    }
    struct stat st, live;
    if (abs(mode) == 2) {
        if (!fstatat(dir, name, &live, AT_SYMLINK_NOFOLLOW)) { result = 0; goto done; }
        if (errno != ENOENT) goto done;
    } else {
        fd = openat(dir, name, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
        if (fd < 0) { if (errno == ENOENT) result = 0; goto done; }
        if (fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_nlink != 1) goto done;
        char buf[8192];
        size_t pos = 0;
        for (;;) {
            ssize_t n = read(fd, buf, sizeof buf);
            if (n < 0 && errno == EINTR) continue;
            if (n < 0) goto done;
            if (!n) break;
            if (pos + (size_t)n > en || memcmp(buf, expected + pos, (size_t)n)) { result = 0; goto done; }
            pos += (size_t)n;
        }
        if (pos != en) { result = 0; goto done; }
    }
    if (faccessat(dir, ".", W_OK | X_OK, 0)) goto done;
    if (mode < 0) { result = 1; goto done; }
    if (mode != 3) {
        stage = g_uuid_string_random();
        tmp = openat(dir, stage, O_WRONLY | O_CLOEXEC | O_CREAT | O_EXCL, 0600);
        if (tmp < 0) goto done;
        size_t pos = 0;
        while (pos < on) {
            ssize_t n = write(tmp, original + pos, on - pos);
            if (n < 0 && errno == EINTR) continue;
            if (n <= 0) goto done;
            pos += (size_t)n;
        }
        if ((mode == 1 && fchmod(tmp, st.st_mode & 0777)) || fsync(tmp)) goto done;
    }
    if (mode == 2) {
        result = !renameat2(dir, stage, dir, name, RENAME_NOREPLACE);
    } else if (!fstatat(dir, name, &live, AT_SYMLINK_NOFOLLOW) &&
               live.st_dev == st.st_dev && live.st_ino == st.st_ino &&
               live.st_ctim.tv_sec == st.st_ctim.tv_sec && live.st_ctim.tv_nsec == st.st_ctim.tv_nsec) {
        result = mode == 3 ? !unlinkat(dir, name, 0) : !renameat(dir, stage, dir, name);
    }
done:
    if (tmp >= 0) {
        close(tmp);
        if (result != 1) unlinkat(dir, stage, 0);
    }
    if (fd >= 0) close(fd);
    if (dir >= 0) close(dir);
    return result;
}

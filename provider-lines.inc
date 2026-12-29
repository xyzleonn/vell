// The wire limit bounds incomplete lines. Only the escaped IPC envelope must
// fit Desktop.next's 4 MiB buffer.
#define MAX_PROVIDER_LINE (32u * 1024u * 1024u)

static void compact_provider_images(JsonNode *node, bool image_result) {
    if (JSON_NODE_HOLDS_OBJECT(node)) {
        JsonObjectIter iter;
        JsonNode *value;
        JsonObject *object = json_node_get_object(node);
        JsonNode *type = json_object_get_member(object, "type");
        bool generation = type && json_node_get_value_type(type) == G_TYPE_STRING &&
                          !strcmp(json_node_get_string(type), "imageGeneration");
        const char *name;
        json_object_iter_init(&iter, object);
        while (json_object_iter_next(&iter, &name, &value))
            compact_provider_images(value, generation && !strcmp(name, "result"));
    } else if (JSON_NODE_HOLDS_ARRAY(node)) {
        JsonArray *items = json_node_get_array(node);
        for (guint i = 0; i < json_array_get_length(items); i++)
            compact_provider_images(json_array_get_element(items, i), false);
    } else if (json_node_get_value_type(node) == G_TYPE_STRING) {
        const char *uri = json_node_get_string(node);
        const char *encoded = uri;
        if (g_str_has_prefix(uri, "data:image/")) {
            encoded = strstr(uri, ";base64,");
            if (!encoded) return;
            encoded += 8;
        } else if (!image_result) return;
        if (strlen(encoded) < 65536) return;
        gsize size;
        g_autofree guchar *bytes = g_base64_decode(encoded, &size);
        g_autofree char *dir = g_build_filename(g_get_user_cache_dir(), "vell", "provider-images", NULL);
        g_autofree char *hash = g_compute_checksum_for_data(G_CHECKSUM_SHA256, bytes, size);
        g_autofree char *path = g_build_filename(dir, hash, NULL);
        if (size && g_mkdir_with_parents(dir, 0700) == 0 &&
            g_file_set_contents_full(path, (const char *)bytes, size,
                                     G_FILE_SET_CONTENTS_CONSISTENT, 0600, NULL)) {
            g_autofree char *local = g_filename_to_uri(path, NULL, NULL);
            json_node_set_string(node, local);
        } else {
            json_node_set_string(node, "[image omitted: cache unavailable]");
        }
    }
}

static void provider_warning(Child *child) {
    const char *message = "Skipped an oversized provider message. Listening for further replies.";
    event("childError", child->key, message, strlen(message));
}

static void provider_line(Child *child) {
    const char *data = child->line->str;
    size_t length = child->line->len;
    g_autofree char *compact = NULL;
    if (length >= MAX_EVENT / 2) {
        g_autoptr(JsonParser) parser = json_parser_new();
        if (json_parser_load_from_data(parser, data, length, NULL)) {
            JsonNode *root = json_parser_get_root(parser);
            if (root) {
                compact_provider_images(root, false);
                compact = json_to_string(root, FALSE);
                data = compact;
                length = strlen(data);
            }
        }
    }
    if (length > MAX_EVENT) return provider_warning(child);
    g_autofree char *json = encode_event("childLine", child->key, data, length);
    if (strlen(json) > MAX_EVENT) return provider_warning(child);
    g_queue_push_tail(&events, g_steal_pointer(&json));
}

static void provider_bytes(Child *child, const char *data, size_t length) {
    while (length) {
        const char *end = memchr(data, '\n', length);
        size_t n = end ? (size_t)(end - data) : length;
        if (!child->skipping_line) {
            if (n > MAX_PROVIDER_LINE - child->line->len) {
                child->skipping_line = true;
                provider_warning(child);
            } else {
                g_string_append_len(child->line, data, n);
                if (end) provider_line(child);
            }
        }
        if (end || child->skipping_line) {
            if (child->line->allocated_len > MAX_EVENT) {
                g_string_free(child->line, TRUE);
                child->line = g_string_new(NULL);
            } else g_string_truncate(child->line, 0);
        }
        if (!end) break;
        child->skipping_line = false;
        data = end + 1;
        length -= n + 1;
    }
}

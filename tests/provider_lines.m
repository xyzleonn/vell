// Run with macos/test_provider_lines.sh. Optional stdin is a JSONL image event.
#include "../host.c"

static void expect_event(const char *fragment) {
    g_autofree char *json = g_queue_pop_head(&events);
    g_assert_nonnull(json);
    g_assert_cmpuint(strlen(json), <=, MAX_EVENT);
    g_assert_nonnull(strstr(json, fragment));
}

int main(void) {
    Child child = {.lines = true, .key = "fixture", .line = g_string_new(NULL)};
    char chunk[65536];
    size_t n;
    while ((n = fread(chunk, 1, sizeof chunk, stdin))) deliver(&child, 0, chunk, n);
    if (!g_queue_is_empty(&events)) expect_event("file:");

    const char *start = "{\"result\":[{\"image_url\":\"data:image/png;base64,";
    provider_bytes(&child, start, strlen(start));
    memset(chunk, 'A', sizeof chunk);
    for (int i = 0; i < 69; i++) provider_bytes(&child, chunk, sizeof chunk);
    const char *end = "\"}]}\n{}\n";
    provider_bytes(&child, end, strlen(end));
    expect_event("file:");
    expect_event("{}");

    start = "{\"type\":\"imageGeneration\",\"result\":\"";
    provider_bytes(&child, start, strlen(start));
    for (int i = 0; i < 69; i++) provider_bytes(&child, chunk, sizeof chunk);
    provider_bytes(&child, "\"}\n", 3);
    expect_event("file:");

    // Escaping can overflow IPC even when the raw line fits.
    memset(chunk, '\\', sizeof chunk);
    for (int i = 0; i < 33; i++) provider_bytes(&child, chunk, sizeof chunk);
    provider_bytes(&child, "\n", 1);
    expect_event("childError");
    for (int i = 0; i < 514; i++) provider_bytes(&child, chunk, sizeof chunk);
    provider_bytes(&child, "tail\n42\n", 8);
    expect_event("childError");
    expect_event("42");
    g_assert_true(g_queue_is_empty(&events));
    g_string_free(child.line, TRUE);
    puts("PROVIDER_LINES_OK");
}

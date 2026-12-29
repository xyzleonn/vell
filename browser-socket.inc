static gboolean agent_connected(GSocketService *service, GSocketConnection *connection, GObject *unused, gpointer data) {
    (void)service;
    (void)unused;
    (void)data;
    Request *request = g_new0(Request, 1);
    request->epoch = browser_epoch;
    request->connection = g_object_ref(connection);
    request->input = g_data_input_stream_new(g_io_stream_get_input_stream(G_IO_STREAM(connection)));
    g_data_input_stream_read_line_async(request->input, G_PRIORITY_DEFAULT, NULL, asked, request);
    return TRUE;
}

static char *agent_socket;

static void forget_socket(void) { unlink(agent_socket);
#ifdef __APPLE__
    g_autofree char *folder = g_path_get_dirname(agent_socket);
    rmdir(folder);
#endif
 }

static void serve_agents(void) {
    g_autofree char *name = g_strdup_printf("vein-browser-%d.sock", (int)getpid());
#ifdef __APPLE__
    char folder[] = "/tmp/vein-XXXXXXXX";
    if (!mkdtemp(folder)) return;
    g_autofree char *path = g_build_filename(folder, name, NULL);
#else
    g_autofree char *path = g_build_filename(g_get_user_runtime_dir(), name, NULL);
    unlink(path);
#endif
    g_autoptr(GSocketAddress) address = g_unix_socket_address_new(path);
    GSocketService *service = g_socket_service_new();
    if (!g_socket_listener_add_address(G_SOCKET_LISTENER(service), address, G_SOCKET_TYPE_STREAM, G_SOCKET_PROTOCOL_DEFAULT, NULL, NULL, NULL)) {
        g_object_unref(service);
        return;
    }
    chmod(path, 0600);
    agent_socket = g_strdup(path);
    atexit(forget_socket);
    g_signal_connect(service, "incoming", G_CALLBACK(agent_connected), NULL);
#ifndef __APPLE__
    agent_service = service;
#endif
    g_setenv("VEIN_BROWSER_SOCKET", path, TRUE);
}

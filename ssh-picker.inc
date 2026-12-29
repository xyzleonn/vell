/* Local desktop entry point only. Never accept a destination from a web client.
 * OpenSSH itself resolves Include, Match, ProxyJump, identities and addresses. */
static GPtrArray *ssh_aliases(void) {
    GPtrArray *names = g_ptr_array_new_with_free_func(g_free);
    g_autofree char *config = g_build_filename(g_get_home_dir(), ".ssh", "config", NULL);
    g_autofree char *contents = NULL;
    if (!g_file_get_contents(config, &contents, NULL, NULL)) return names;
    g_auto(GStrv) lines = g_strsplit(contents, "\n", -1);
    for (char **line = lines; *line; line++) {
        g_auto(GStrv) parts = g_strsplit_set(g_strstrip(*line), " \t=", -1);
        if (!parts[0] || g_ascii_strcasecmp(parts[0], "Host")) continue;
        for (char **p = parts+1; *p && **p != '#'; p++)
            if (**p && !strpbrk(*p, "*?!") && g_utf8_validate(*p, -1, NULL))
                g_ptr_array_add(names, g_strdup(*p));
    }
    return names;
}

static bool ssh_ports_valid(const char *ports) {
    if (!*ports) return true;
    g_auto(GStrv) fields = g_strsplit(ports, ":", 3);
    for (int i=0; fields[i]; i++) {
        const char *part = fields[i];
        if (i > 1 || !*part || strlen(part)>5 || strspn(part,"0123456789") != strlen(part)
            || atoi(part)<1 || atoi(part)>65535) return false;
    }
    return true;
}

static void ssh_picker(void) {
    g_autoptr(GPtrArray) names = ssh_aliases();
    g_autofree char *host = NULL, *root = NULL, *port = NULL;
#ifdef __APPLE__
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"Open SSH workspace";
    alert.informativeText = @"Choose an SSH host, an absolute remote folder and optionally a loopback port to forward.";
    [alert addButtonWithTitle:@"Connect"];
    [alert addButtonWithTitle:@"Cancel"];
    NSView *form = [[NSView alloc] initWithFrame:NSMakeRect(0,0,350,112)];
    NSComboBox *alias = [[NSComboBox alloc] initWithFrame:NSMakeRect(0,80,350,28)];
    alias.placeholderString = @"Host alias or user@host";
    for (guint i=0; i<names->len; i++) [alias addItemWithObjectValue:[NSString stringWithUTF8String:g_ptr_array_index(names,i)]];
    NSTextField *path = [[NSTextField alloc] initWithFrame:NSMakeRect(0,42,350,26)];
    NSTextField *number = [[NSTextField alloc] initWithFrame:NSMakeRect(0,4,350,26)];
    path.placeholderString = @"/home/user/project";
    number.placeholderString = @"Dev port or local:remote (optional)";
    [form addSubview:alias]; [form addSubview:path]; [form addSubview:number];
    alert.accessoryView = form;
    if ([alert runModal] != NSAlertFirstButtonReturn) return;
    host = g_strdup(alias.stringValue.UTF8String);
    root = g_strdup(path.stringValue.UTF8String);
    port = g_strdup(number.stringValue.UTF8String);
    const char *exe = NSBundle.mainBundle.executablePath.fileSystemRepresentation;
    const char *assets = "";
#else
    GtkWidget *dialog = gtk_dialog_new_with_buttons("Open SSH workspace", GTK_WINDOW(window),
        GTK_DIALOG_MODAL | GTK_DIALOG_DESTROY_WITH_PARENT, "_Cancel", GTK_RESPONSE_CANCEL,
        "_Connect", GTK_RESPONSE_ACCEPT, NULL);
    GtkWidget *box = gtk_dialog_get_content_area(GTK_DIALOG(dialog));
    gtk_box_set_spacing(GTK_BOX(box), 8);
    gtk_container_set_border_width(GTK_CONTAINER(box), 16);
    GtkWidget *alias = gtk_combo_box_text_new_with_entry();
    for (guint i=0; i<names->len; i++)
        gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(alias), g_ptr_array_index(names,i));
    GtkWidget *path = gtk_entry_new(), *number = gtk_entry_new();
    GtkWidget *fields[] = {alias, path, number};
    const char *labels[] = {"_SSH host alias or user@host", "_Remote folder (absolute path)", "_Loopback port or local:remote (optional)"};
    for (int i=0; i<3; i++) {
        GtkWidget *label = gtk_label_new_with_mnemonic(labels[i]);
        gtk_label_set_mnemonic_widget(GTK_LABEL(label), fields[i]);
        gtk_widget_set_halign(label, GTK_ALIGN_START);
        gtk_container_add(GTK_CONTAINER(box), label);
        gtk_container_add(GTK_CONTAINER(box), fields[i]);
    }
    gtk_entry_set_width_chars(GTK_ENTRY(path), 38);
    gtk_widget_show_all(dialog);
    if (gtk_dialog_run(GTK_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT) {
        host = g_strdup(gtk_entry_get_text(GTK_ENTRY(gtk_bin_get_child(GTK_BIN(alias)))));
        root = g_strdup(gtk_entry_get_text(GTK_ENTRY(path)));
        port = g_strdup(gtk_entry_get_text(GTK_ENTRY(number)));
    }
    gtk_widget_destroy(dialog);
    if (!host) return;
    const char *exe = "/proc/self/exe", *assets = assets_directory ? assets_directory : view_directory;
#endif
    g_strstrip(host); g_strstrip(port);
    if (!*host || *host=='-' || strspn(host,"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.:@") != strlen(host)
        || *root != '/' || !strcmp(root,"/") || !ssh_ports_valid(port)
        || (strchr(host,'@') && strchr(host,':') && strchr(host,':') < strchr(host,'@'))) {
        const char *reason = "Enter an SSH alias, an absolute project path and optionally a port from 1 to 65535.";
        event("hostError","",reason,strlen(reason));
        return;
    }
    char *args[] = {(char *)exe,(char *)assets,"--ssh-window",host,root,port,NULL};
    g_autoptr(GError) error = NULL;
    if (!g_spawn_async(NULL,args,NULL,0,NULL,NULL,NULL,&error))
        event("hostError","",error->message,strlen(error->message));
}

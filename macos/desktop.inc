#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSWindow *window;
static WKWebView *shell, *preview;
static NSURL *page;
static NSString *stringOf(const char *s, size_t n) {
    return [[NSString alloc] initWithBytes:s length:n encoding:NSUTF8StringEncoding];
}

@interface BloodDesktop : NSObject <NSWindowDelegate, NSApplicationDelegate, NSMenuItemValidation, WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate>
@end
static BloodDesktop *desktop;
#include "browser.inc"
#include "voice.inc"

static void mac_remote_status(const char *script) {
    [shell evaluateJavaScript:@(script) completionHandler:nil];
}

static NSEvent *dragStart;
static BOOL integratedHeader, closing;

static void close_workspace(void) {
    if (!integratedHeader || !shell || shell.loading) { closed = true; return; }
    if (closing) return;
    closing = YES;
    // Use View2's close handler so pending notes and drafts reach the engine before quit.
    [shell evaluateJavaScript:@"document.getElementById('quit').click()" completionHandler:^(id result, NSError *error) {
        if (error) closed = true;
    }];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2*NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        closed = true;
    });
}

static void update_header(void) {
    if (!integratedHeader || !shell) return;
    NSButton *zoom = [window standardWindowButton:NSWindowZoomButton];
    NSRect button = [zoom convertRect:zoom.bounds toView:nil];
    BOOL full = (window.styleMask & NSWindowStyleMaskFullScreen) != 0;
    CGFloat inset = full ? 12 : MAX(82, NSMaxX(button) + 12);
    CGFloat height = full ? 36 : MAX(32, 2 * (NSHeight(shell.bounds) - NSMidY(button)));
    NSString *script = [NSString stringWithFormat:
        @"document.documentElement.style.setProperty('--window-inset','%.0fpx');"
         "document.documentElement.style.setProperty('--window-height','%.0fpx')",inset,MIN(height,52)];
    [shell evaluateJavaScript:script completionHandler:nil];
}

@implementation BloodDesktop
- (BOOL)validateMenuItem:(NSMenuItem *)item {
    if (item.action == @selector(menuAction:))
        return shell && !shell.loading && !window.attachedSheet;
    return YES;
}
- (void)menuAction:(NSMenuItem *)sender {
    NSString *action = [sender.representedObject isKindOfClass:NSString.class] ? sender.representedObject : nil;
    if (!action.length || !shell || shell.loading || window.attachedSheet) return;
    NSString *script = [NSString stringWithFormat:@"window.vellMenuAction?.('%@')", action];
    [shell evaluateJavaScript:script completionHandler:nil];
}
- (void)windowDidEnterFullScreen:(NSNotification *)note { update_header(); }
- (void)windowDidExitFullScreen:(NSNotification *)note { update_header(); }
- (BOOL)windowShouldClose:(NSWindow *)sender { close_workspace(); return NO; }
- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    if (!flag && window) [window makeKeyAndOrderFront:nil];
    return YES;
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
    close_workspace();
    return NSTerminateCancel;
}
// The Dock, a logout and a restart ask with this event. The cancel above would stop them, so accept it here.
- (void)quitEvent:(NSAppleEventDescriptor *)event reply:(NSAppleEventDescriptor *)reply { close_workspace(); }
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))reply {
    NSURL *url = action.request.URL;
    BOOL web = [@[@"http", @"https"] containsObject:url.scheme];
    if (view != shell && web && !action.targetFrame) {
        [view loadRequest:action.request];
        reply(WKNavigationActionPolicyCancel);
        return;
    }
    BOOL allowed = view == shell ? [url isEqual:page] && action.targetFrame.mainFrame : web;
    if (view == shell && action.targetFrame && !action.targetFrame.mainFrame && action.sourceFrame.mainFrame)
        allowed = [url isEqual:[page.URLByDeletingLastPathComponent URLByAppendingPathComponent:@"artifact.html"]];
    if (!allowed && web && action.sourceFrame.mainFrame && action.navigationType == WKNavigationTypeLinkActivated)
        [NSWorkspace.sharedWorkspace openURL:url];
    reply(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (view == shell) update_header();
    if (view == mine || view == agent) {
        const char *url = view.URL.absoluteString.UTF8String ?: "";
        event(view == agent ? "webAgentUrl" : "webUrl", "", url, strlen(url));
        if (view == mine) event("webReady", "", url, strlen(url));
    }
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)msg {
    if (msg.webView != shell || !msg.frameInfo.mainFrame || ![shell.URL isEqual:page] ||
        ![msg.body isKindOfClass:NSDictionary.class]) return;
    NSString *op = msg.body[@"op"];
    if ([op isEqual:@"saveArtifact"]) {
        NSString *name = msg.body[@"name"], *encoded = msg.body[@"data"];
        if (![name isKindOfClass:NSString.class] || ![encoded isKindOfClass:NSString.class] ||
            !name.length || ![name.lastPathComponent isEqual:name] || encoded.length > 12 * 1024 * 1024) return;
        NSData *bytes = [[NSData alloc] initWithBase64EncodedString:encoded options:0];
        if (!bytes) return;
        NSSavePanel *panel = NSSavePanel.savePanel;
        panel.nameFieldStringValue = name;
        [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse result) {
            if (result == NSModalResponseOK && ![bytes writeToURL:panel.URL atomically:YES])
                event("hostError", "", "Save failed.", 12);
        }];
        return;
    }
    if ([op isEqual:@"captureViewport"]) { snapshot(NULL); return; }
    if ([@[@"voiceStart",@"voiceStop",@"voiceCancel"] containsObject:op]) {
        if ([NSBundle.mainBundle objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"]) dictation(op);
        else if ([op isEqual:@"voiceStart"]) voice_message(@"notice",@"Dictation requires running Vell.app with microphone permission.");
        return;
    }
    NSData *json = [NSJSONSerialization dataWithJSONObject:msg.body options:0 error:nil];
    if (json.length && json.length < MAX_EVENT) {
        char *payload = g_strndup(json.bytes,json.length);
        if (remote_switch(payload)) g_free(payload);
        else g_queue_push_tail(&events,payload);
    }
}
- (void)webView:(WKWebView *)view runJavaScriptConfirmPanelWithMessage:(NSString *)message
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))reply {
    if (view == shell && !frame.mainFrame) { reply(NO); return; }
    NSAlert *alert = [NSAlert new];
    alert.messageText = message;
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];
    [alert beginSheetModalForWindow:window completionHandler:^(NSModalResponse result) {
        reply(result == NSAlertFirstButtonReturn);
    }];
}
- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)params
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))reply {
    if (view == shell && !frame.mainFrame) { reply(nil); return; }
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.allowsMultipleSelection = params.allowsMultipleSelection;
    [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse result) {
        reply(result == NSModalResponseOK ? panel.URLs : nil);
    }];
}
@end

static NSMenu *addMenu(NSString *name) {
    NSMenu *sub = [[NSMenu alloc] initWithTitle:name];
    [NSApp.mainMenu addItemWithTitle:name action:NULL keyEquivalent:@""].submenu = sub;
    return sub;
}
static NSMenuItem *addItem(NSMenu *sub, NSString *title, SEL action, NSString *key, NSEventModifierFlags mask, id target, id object) {
    NSMenuItem *item = [sub addItemWithTitle:title action:action keyEquivalent:key];
    if (mask) item.keyEquivalentModifierMask = mask;
    if (target) item.target = target;
    if (object) item.representedObject = object;
    return item;
}
static NSMenuItem *addAction(NSMenu *sub, NSString *title, NSString *actionId, NSString *key, NSEventModifierFlags mask) {
    return addItem(sub, title, @selector(menuAction:), key, mask, desktop, actionId);
}
static void setupMenus(BOOL view2, NSString *name) {
    const NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    const NSEventModifierFlags cmdShift = NSEventModifierFlagCommand | NSEventModifierFlagShift;
    const NSEventModifierFlags cmdOpt = NSEventModifierFlagCommand | NSEventModifierFlagOption;
    const NSEventModifierFlags cmdCtrl = NSEventModifierFlagCommand | NSEventModifierFlagControl;
    NSApp.mainMenu = [NSMenu new];

    NSMenu *appMenu = addMenu(name);
    addItem(appMenu, [@"About " stringByAppendingString:name], @selector(orderFrontStandardAboutPanel:), @"", 0, NSApp, nil);
    [appMenu addItem:[NSMenuItem separatorItem]];
    if (view2) {
        addAction(appMenu, @"Settings…", @"settings", @",", cmd);
        [appMenu addItem:[NSMenuItem separatorItem]];
    }
    addItem(appMenu, [@"Hide " stringByAppendingString:name], @selector(hide:), @"h", cmd, NSApp, nil);
    addItem(appMenu, @"Hide Others", @selector(hideOtherApplications:), @"h", cmdOpt, NSApp, nil);
    addItem(appMenu, @"Show All", @selector(unhideAllApplications:), @"", 0, NSApp, nil);
    [appMenu addItem:[NSMenuItem separatorItem]];
    addItem(appMenu, [@"Quit " stringByAppendingString:name], @selector(terminate:), @"q", cmd, NSApp, nil);

    if (view2) {
        NSMenu *fileMenu = addMenu(@"File");
        addAction(fileMenu, @"New Chat", @"newChat", @"n", cmd);
        addAction(fileMenu, @"Open Folder…", @"openFolder", @"o", cmd);
        addAction(fileMenu, @"Open SSH Workspace…", @"openSSH", @"", 0);
        addAction(fileMenu, @"Import from GitHub…", @"importGithub", @"", 0);
        [fileMenu addItem:[NSMenuItem separatorItem]];
        addAction(fileMenu, @"Attach Files…", @"attachFiles", @"", 0);
        addAction(fileMenu, @"Copy Conversation as Markdown", @"exportMarkdown", @"", 0);
    }

    NSMenu *editMenu = addMenu(@"Edit");
    addItem(editMenu, @"Undo", @selector(undo:), @"z", cmd, nil, nil);
    addItem(editMenu, @"Redo", @selector(redo:), @"z", cmdShift, nil, nil);
    [editMenu addItem:[NSMenuItem separatorItem]];
    addItem(editMenu, @"Cut", @selector(cut:), @"x", cmd, nil, nil);
    addItem(editMenu, @"Copy", @selector(copy:), @"c", cmd, nil, nil);
    addItem(editMenu, @"Paste", @selector(paste:), @"v", cmd, nil, nil);
    addItem(editMenu, @"Select All", @selector(selectAll:), @"a", cmd, nil, nil);
    if (view2) {
        [editMenu addItem:[NSMenuItem separatorItem]];
        addAction(editMenu, @"Search…", @"search", @"p", cmd);
    }

    if (view2) {
        NSMenu *viewMenu = addMenu(@"View");
        addAction(viewMenu, @"Toggle Sidebar", @"toggleSide", @"b", cmd);
        addAction(viewMenu, @"Toggle Side Panel", @"togglePanel", @"b", cmdShift);
        [viewMenu addItem:[NSMenuItem separatorItem]];
        addAction(viewMenu, @"Show Changes", @"showDiff", @"d", cmd);
        addAction(viewMenu, @"Terminal", @"showTerminal", @"", 0);
        addAction(viewMenu, @"Notes", @"showNotes", @"j", cmd);
        addAction(viewMenu, @"Workspace Files", @"workspaceFiles", @"", 0);
        addAction(viewMenu, @"Checks and Merge", @"showReview", @"", 0);
        addAction(viewMenu, @"Approvals Inbox", @"showInbox", @"", 0);
        addAction(viewMenu, @"Swarm", @"showSwarm", @"", 0);
        addAction(viewMenu, @"Agent Timeline", @"showTimeline", @"", 0);
        [viewMenu addItem:[NSMenuItem separatorItem]];
        addAction(viewMenu, @"Actual Size", @"zoomReset", @"0", cmd);
        addAction(viewMenu, @"Zoom In", @"zoomIn", @"+", cmd);
        addAction(viewMenu, @"Zoom Out", @"zoomOut", @"-", cmd);
        [viewMenu addItem:[NSMenuItem separatorItem]];
        addItem(viewMenu, @"Enter Full Screen", @selector(toggleFullScreen:), @"f", cmdCtrl, nil, nil);

        NSMenu *chatMenu = addMenu(@"Chat");
        addAction(chatMenu, @"Change Agent or Model…", @"togglePicker", @"", 0);
        addAction(chatMenu, @"Toggle Plan Mode", @"togglePlanMode", @"", 0);
        addAction(chatMenu, @"Split Conversations", @"openSplit", @"", 0);
        addAction(chatMenu, @"Chat Chapters", @"openChapters", @"", 0);
        addAction(chatMenu, @"Prompt Templates…", @"openPrompts", @"", 0);
        addAction(chatMenu, @"Project Memory…", @"openMemory", @"", 0);
        addAction(chatMenu, @"Hand Off to Another Agent…", @"openHandoff", @"", 0);
        [chatMenu addItem:[NSMenuItem separatorItem]];
        addAction(chatMenu, @"Dictate", @"dictate", @"", 0);
        addAction(chatMenu, @"Start Over with Empty Context", @"newSession", @"", 0);
        addAction(chatMenu, @"Compact Context", @"compact", @"", 0);
        addAction(chatMenu, @"Stop Agent", @"stopAgent", @"", 0);

        NSMenu *goMenu = addMenu(@"Go");
        addAction(goMenu, @"Issues on GitHub", @"openIssues", @"i", cmd);
        addAction(goMenu, @"Pull Requests on GitHub", @"openPulls", @"", 0);
        addAction(goMenu, @"Skills", @"openSkills", @"k", cmd);
        addAction(goMenu, @"Usage & Limits", @"openUsage", @"u", cmd);
        addAction(goMenu, @"While You Were Away", @"openRecap", @"r", cmd);
        addAction(goMenu, @"Dictionary", @"openWords", @"", 0);
        addAction(goMenu, @"Project Context Files", @"openContext", @"", 0);
    }

    NSMenu *winMenu = addMenu(@"Window");
    addItem(winMenu, @"Close", @selector(performClose:), @"w", cmd, nil, nil);
    addItem(winMenu, @"Minimize", @selector(performMiniaturize:), @"m", cmd, nil, nil);
    addItem(winMenu, @"Zoom", @selector(performZoom:), @"", 0, nil, nil);
    [winMenu addItem:[NSMenuItem separatorItem]];
    addItem(winMenu, @"Bring All to Front", @selector(arrangeInFront:), @"", 0, nil, nil);
    NSApp.windowsMenu = winMenu;
}

int32_t bw_init(const char *directory, size_t length) {
    @autoreleasepool {
        NSString *resources = NSBundle.mainBundle.resourcePath;
        if ([NSBundle.mainBundle.bundlePath.pathExtension isEqual:@"app"])
            setenv("BLOODLINE_HOME",resources.fileSystemRepresentation,1);
        NSString *path = [NSString stringWithFormat:@"%s:%@/.local/bin:%@/.cargo/bin:%@/.opencode/bin:/opt/homebrew/bin:/usr/local/bin",
            getenv("PATH") ?: "/usr/bin:/bin", NSHomeDirectory(), NSHomeDirectory(), NSHomeDirectory()];
        setenv("PATH",path.fileSystemRepresentation,1);
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
        desktop = [BloodDesktop new];
        NSApp.delegate = desktop;
        BOOL view2 = [[NSBundle.mainBundle objectForInfoDictionaryKey:@"BloodlineView"] isEqual:@"view2"];
        NSString *name = view2 ? @"Vell" : @"Bloodline";
        setupMenus(view2, name);
        [NSApp finishLaunching];
        [NSAppleEventManager.sharedAppleEventManager setEventHandler:desktop andSelector:@selector(quitEvent:reply:)
            forEventClass:kCoreEventClass andEventID:kAEQuitApplication];
        if (view2 && !getenv("BLOOD_WORKSPACE_STATE")) {
            NSString *parent = NSProcessInfo.processInfo.environment[@"XDG_STATE_HOME"];
            if (!parent.length) parent = [NSHomeDirectory() stringByAppendingPathComponent:@".local/state"];
            NSString *state = [parent stringByAppendingPathComponent:@"blood-workspace-2"];
            setenv("BLOOD_WORKSPACE_STATE",state.fileSystemRepresentation,1);
        }
        NSString *base = length ? stringOf(directory,length) :
            [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:(view2 ? @"view2" : @"view")];
        NSString *remoteDir = [resources stringByAppendingPathComponent:(view2 ? @"remote" : @"view")];
        if (view2 && ![NSFileManager.defaultManager fileExistsAtPath:[remoteDir stringByAppendingPathComponent:@"index.html"]]) {
            remoteDir = [resources stringByAppendingPathComponent:@"view"];
        }
        view_directory = g_strdup(remoteDir.fileSystemRepresentation);
        if (view2 && !ssh_window) serve_agents();
        page = [NSURL fileURLWithPath:[base stringByAppendingPathComponent:@"index.html"]];
        if (![NSFileManager.defaultManager fileExistsAtPath:page.path]) return 0;
        signal(SIGPIPE, SIG_IGN);
        children = g_hash_table_new(g_str_hash, g_str_equal);
        NSRect screen = NSScreen.mainScreen ? NSScreen.mainScreen.visibleFrame : NSMakeRect(0,0,1440,900);
        NSRect rect = NSMakeRect(0,0,MAX(520,MIN(1440,screen.size.width)),MAX(360,MIN(900,screen.size.height-32)));
        window = [[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskTitled |
            NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
            backing:NSBackingStoreBuffered defer:NO];
        window.title = name;
        window.delegate = desktop;
        window.releasedWhenClosed = NO;
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config.userContentController addScriptMessageHandler:desktop name:@"blood"];
        shell = [[WKWebView alloc] initWithFrame:rect configuration:config];
        shell.navigationDelegate = desktop;
        shell.UIDelegate = desktop;
        integratedHeader = view2;
        if (view2) {
            window.styleMask |= NSWindowStyleMaskFullSizeContentView;
            window.titleVisibility = NSWindowTitleHidden;
            window.titlebarAppearsTransparent = YES;
            window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
            window.collectionBehavior |= NSWindowCollectionBehaviorFullScreenPrimary;
            window.contentMinSize = NSMakeSize(520,360);
            [config.userContentController addUserScript:[[WKUserScript alloc]
                initWithSource:@"document.documentElement.classList.add('mac-window')"
                injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
        }
        window.contentView = shell;
        [window center];
        [window makeKeyAndOrderFront:nil];
        [NSApp activateIgnoringOtherApps:YES];
        [shell loadFileURL:page allowingReadAccessToURL:page.URLByDeletingLastPathComponent];
        tick_id = g_timeout_add_seconds(20,tick,NULL);
        sigterm_id = g_unix_signal_add(SIGTERM,close_on_signal,NULL);
        sigint_id = g_unix_signal_add(SIGINT,close_on_signal,NULL);
        return 1;
    }
}

int64_t bw_next(char *buffer, size_t capacity) {
    if (ssh_backend) {
        while (!closed && g_queue_is_empty(&events)) g_main_context_iteration(NULL, TRUE);
    } else do {
        @autoreleasepool {
            for (int i=0; i<16 && g_main_context_iteration(NULL,FALSE); ++i) {}
            for (int i=0; i<32 && !closed; ++i) {
                NSDate *until = i || !g_queue_is_empty(&events) ? NSDate.distantPast :
                    [NSDate dateWithTimeIntervalSinceNow:0.016];
                NSEvent *e = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:until
                    inMode:NSDefaultRunLoopMode dequeue:YES];
                if (!e) break;
                if (integratedHeader && e.window == window && e.type == NSEventTypeLeftMouseDown)
                    dragStart = e;
                if (e.type == NSEventTypeLeftMouseUp) dragStart = nil;
                [NSApp sendEvent:e];
            }
            [NSApp updateWindows];
        }
    } while (!closed && g_queue_is_empty(&events));
    if (closed) return -1;
    g_autofree char *json = g_queue_pop_head(&events);
    size_t n = strlen(json);
    if (n > capacity) return 0;
    memcpy(buffer,json,n);
    return n;
}

void bw_display(const char *json, size_t length) {
    if (ssh_backend) { ssh_display(json, length); return; }
    @autoreleasepool {
        web_broadcast(json,length);
        NSString *payload = stringOf(json,length);
        if (!payload) return;
        [shell evaluateJavaScript:[NSString stringWithFormat:@"window.receive?.(%@)",payload]
                completionHandler:nil];
    }
}
void bw_choose(const char *purpose, size_t length) {
    if (ssh_backend) return;
    NSString *key = stringOf(purpose,length);
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.canChooseFiles = [@[@"skillFile",@"soulFile"] containsObject:key];
    panel.canChooseDirectories = !panel.canChooseFiles;
    panel.canCreateDirectories = panel.canChooseDirectories;
    [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse result) {
        if (result == NSModalResponseOK) {
            const char *path = panel.URL.fileSystemRepresentation;
            event("chosen",key.UTF8String,path,strlen(path));
        }
    }];
}
void bw_copy(const char *text, size_t length) {
    if (ssh_backend) return;
    NSString *value = stringOf(text,length);
    if (!value) return;
    [NSPasteboard.generalPasteboard clearContents];
    [NSPasteboard.generalPasteboard setString:value forType:NSPasteboardTypeString];
}
void bw_window(const char *action, size_t length) {
    if (ssh_backend) return;
    NSString *command = stringOf(action,length);
    if ([command isEqual:@"size"]) [window zoom:nil];
    if ([command hasPrefix:@"noState "]) {
        // Opened from the Finder or the Dock, the line in the terminal is seen by nobody.
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"Vell cannot open its saved chats";
        alert.informativeText = [NSString stringWithFormat:@"Close the other Vell window if there is one. Otherwise check that the disk has free space and that you can write to this folder:\n%@\n\nNothing was changed.",
            [command substringFromIndex:8]];
        [NSApp activateIgnoringOtherApps:YES];
        [alert runModal];
    }
    if ([command isEqual:@"move"] && dragStart && (NSEvent.pressedMouseButtons & 1)) {
        NSEvent *down = dragStart;
        dragStart = nil;
        [window performWindowDragWithEvent:down];
    }
}

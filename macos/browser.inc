// The agent and the user's preview have separate nonpersistent data stores.
// Neither has the desktop script handler.
static unsigned browser_epoch;
static WKWebView *mine, *agent;
static BOOL halted, agentSelected, browserAllowed;
static NSRect viewport;
#include "../browser-common.inc"

static void layout_preview(void) {
    preview.hidden = NSIsEmptyRect(viewport);
    if (!preview.hidden) preview.frame = viewport;
}

static void switch_browser(BOOL useAgent) {
    if (useAgent && (halted || !browserAllowed)) return;
    agentSelected = useAgent;
    [preview removeFromSuperview];
    preview = useAgent ? agent : mine;
    if (preview) {
        [shell addSubview:preview];
        layout_preview();
    }
}

static void discard_agent(void) {
    ++browser_epoch;
    [agent stopLoading];
    if (agentSelected) switch_browser(NO);
    agent = nil;
}

void bw_browser_access(int32_t enabled) {
    if (ssh_backend || browserAllowed == (enabled != 0)) return;
    browserAllowed = enabled != 0;
    if (!browserAllowed) discard_agent();
}

void bw_frame(const char *rect, size_t length) {
    if (ssh_backend) return;
    g_autofree char *value = copy_text(rect,length);
    int x,y,w,h;
    viewport = NSZeroRect;
    if (sscanf(value,"%d,%d,%d,%d",&x,&y,&w,&h)==4 && x>=0 && y>=0 && w>0 && h>0)
        viewport = NSMakeRect(x,shell.isFlipped ? y : NSHeight(shell.bounds)-y-h,w,h);
    layout_preview();
}

static WKContentWorld *isolated(void) { return [WKContentWorld worldWithName:@"vein-agent"]; }

void bw_preview(const char *url, size_t length) {
    if (ssh_backend) return;
    if (!length) {
        discard_agent();
        [mine stopLoading];
        [mine removeFromSuperview];
        preview = mine = nil;
        return;
    }
    NSString *s = stringOf(url,length);
    if ([s isEqual:@"halt"]) { halted = YES; discard_agent(); return; }
    if ([s isEqual:@"resume"]) { halted = NO; return; }
    if ([s isEqual:@"agent"] || [s isEqual:@"mine"]) { switch_browser([s isEqual:@"agent"]); return; }
    if ([s isEqual:@"back"]) { [preview goBack]; return; }
    if ([s isEqual:@"forward"]) { [preview goForward]; return; }
    if ([s isEqual:@"reload"]) { [preview reload]; return; }
    if ([s isEqual:@"pick"]) {
        WKWebView *source = preview;
        if (!source) return;
        [window makeFirstResponder:source];
        [source callAsyncJavaScript:@(PICK_SCRIPT) arguments:@{} inFrame:nil inContentWorld:isolated()
          completionHandler:^(id result, NSError *error) {
            if (source == preview && [result isKindOfClass:NSString.class] && [result length])
                event("webPicked","",[result UTF8String],strlen([result UTF8String]));
        }];
        return;
    }
    NSURL *target = [NSURL URLWithString:s];
    if (![@[@"http",@"https"] containsObject:target.scheme] || !target.host.length) return;
    if (!preview) {
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:@(capture_logs)
            injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
        preview = [[WKWebView alloc] initWithFrame:NSMakeRect(0,0,960,640) configuration:config];
        preview.navigationDelegate = desktop;
        if (agentSelected) agent = preview; else mine = preview;
        switch_browser(agentSelected);
    }
    [preview loadRequest:[NSURLRequest requestWithURL:target]];
}

static void snapshot(Request *request) {
    WKWebView *source = request ? agent : preview;
    void (^finish)(NSImage *,NSError *) = ^(NSImage *image,NSError *error) {
        NSString *png = @"";
        if (image && source == (request ? agent : preview)) {
            NSBitmapImageRep *bitmap = [NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
            png = [[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}]
                    base64EncodedStringWithOptions:0] ?: @"";
        }
        if (request) answer(request,png.length>0,png.length ? png.UTF8String : "Snapshot unavailable.");
        else [shell callAsyncJavaScript:@"window.viewportReady?.(png)" arguments:@{@"png":png}
            inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
    };
    if (source) [source takeSnapshotWithConfiguration:nil completionHandler:finish];
    else finish(nil,nil);
}

static void read_page(Request *r, BOOL logs) {
    NSString *script = logs ? @"return window.__veinLogs?.join('\\n').slice(-16000)||'No console messages.'" : @(READ_PAGE);
    [agent callAsyncJavaScript:script arguments:@{} inFrame:nil inContentWorld:logs ? WKContentWorld.pageWorld : isolated()
      completionHandler:^(id value, NSError *error) {
        BOOL ok = [value isKindOfClass:NSString.class];
        answer(r,ok,ok ? [value UTF8String] : "Page unavailable.");
    }];
}

static gboolean loaded(gpointer data) {
    Request *r = data;
    if (!agent || r->epoch != browser_epoch) answer(r,false,"Page closed.");
    else if (++r->waited < 3 || (agent.loading && r->waited < 100)) return G_SOURCE_CONTINUE;
    else if (agent.loading || !agent.URL) answer(r,false,"Page did not load.");
    else read_page(r,NO);
    return G_SOURCE_REMOVE;
}

static void asked(GObject *stream, GAsyncResult *result, gpointer data) {
    Request *r = data;
    gsize length = 0;
    g_autofree char *line = g_data_input_stream_read_line_finish(G_DATA_INPUT_STREAM(stream),result,&length,NULL);
    if (halted || !browserAllowed || r->epoch != browser_epoch) { answer(r,false,"Agent browsing stopped."); return; }
    id obj = line && length < MAX_EVENT ? [NSJSONSerialization JSONObjectWithData:
        [NSData dataWithBytes:line length:length] options:0 error:nil] : nil;
    NSString *op = [obj isKindOfClass:NSDictionary.class] ? obj[@"op"] : nil;
    if (![@[@"open",@"read",@"console",@"screenshot",@"back",@"type",@"click"] containsObject:op]) {
        answer(r,false,"Invalid browser request."); return;
    }
    switch_browser(YES);
    event("webWatch","",op.UTF8String,strlen(op.UTF8String));
    if ([op isEqual:@"open"]) {
        NSString *url = obj[@"url"];
        NSURL *target = [url isKindOfClass:NSString.class] ? [NSURL URLWithString:url] : nil;
        if (!target.host.length || ![@[@"http",@"https"] containsObject:target.scheme]) {
            answer(r,false,"Expected an HTTP or HTTPS address."); return;
        }
        bw_preview(url.UTF8String,strlen(url.UTF8String));
        g_timeout_add(200,loaded,r);
    } else if (!agent) answer(r,false,"Open a page first.");
    else if ([op isEqual:@"screenshot"]) snapshot(r);
    else if ([op isEqual:@"back"]) { [agent goBack]; g_timeout_add(200,loaded,r); }
    else if ([op isEqual:@"read"] || [op isEqual:@"console"]) read_page(r,[op isEqual:@"console"]);
    else {
        if (![obj[@"ref"] isKindOfClass:NSNumber.class] ||
            ([op isEqual:@"type"] && ![obj[@"text"] isKindOfClass:NSString.class])) {
            answer(r,false,"Invalid control or text."); return;
        }
        NSDictionary *args = @{@"ref":obj[@"ref"],@"text":[op isEqual:@"type"] ? obj[@"text"] : @"",
            @"typing":@([op isEqual:@"type"]),@"submit":@([obj[@"submit"] isEqual:@YES])};
        [agent callAsyncJavaScript:@(ACTION_SCRIPT) arguments:args inFrame:nil inContentWorld:isolated()
          completionHandler:^(id value,NSError *error) {
            if ([value isEqual:@""]) g_timeout_add(200,loaded,r);
            else answer(r,false,[value isKindOfClass:NSString.class] ? [value UTF8String] : "Action failed.");
        }];
    }
}
#include "../browser-socket.inc"

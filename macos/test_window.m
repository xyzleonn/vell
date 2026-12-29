// Loaded into the app by smoke.sh.
// Keeps the window in front, because a covered page gets no animation frames and its checks never finish.
// With BLOOD_WORKSPACE_SMOKE_QUIT=1, sends the quit event of the Dock, a logout and a restart, and checks
// that the app does not answer "canceled", which would stop the logout.
// With BLOOD_WORKSPACE_SMOKE_ALERT=1, prints the texts of the alert that is open and closes it.
#import <Cocoa/Cocoa.h>
static void quit(void) {
    NSAppleEventDescriptor *event = [NSAppleEventDescriptor appleEventWithEventClass:kCoreEventClass
        eventID:kAEQuitApplication targetDescriptor:NSAppleEventDescriptor.currentProcessDescriptor
        returnID:kAutoGenerateReturnID transactionID:kAnyTransactionID];
    [event setAttributeDescriptor:[NSAppleEventDescriptor descriptorWithEnumCode:kAELogOut] forKeyword:kAEQuitReason];
    NSError *error = nil;
    NSAppleEventDescriptor *answer = [event sendEventWithOptions:NSAppleEventSendWaitForReply timeout:5 error:&error];
    int code = [answer paramDescriptorForKeyword:keyErrorNumber].int32Value;
    if (answer && !error && !code) puts("QUIT_OK");
    else printf("Quit event answered %d (%ld)\n", code, (long)error.code);
    fflush(stdout);
}
static void print(NSView *view) {
    if ([view isKindOfClass:NSTextField.class]) puts(((NSTextField *)view).stringValue.UTF8String);
    for (NSView *child in view.subviews) print(child);
}
__attribute__((constructor)) static void start(void) {
    unsetenv("DYLD_INSERT_LIBRARIES");
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidUpdateNotification object:nil queue:nil
        usingBlock:^(NSNotification *note) {
            NSWindow *window = note.object;
            if (window.sheetParent || window.level != NSNormalWindowLevel) return;
            window.level = NSFloatingWindowLevel;
            [window orderFrontRegardless];
        }];
    if (getenv("BLOOD_WORKSPACE_SMOKE_QUIT"))
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2*NSEC_PER_SEC), dispatch_get_main_queue(), ^{ quit(); });
    if (getenv("BLOOD_WORKSPACE_SMOKE_ALERT"))
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3*NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            print(NSApp.modalWindow.contentView);
            fflush(stdout);
            [NSApp abortModal];
        });
}

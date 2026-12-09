#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

@interface TranscriptPlayer : WKWebView <WKUIDelegate, WKNavigationDelegate>
@property (strong) NSURL *serviceURL;
@end

@implementation TranscriptPlayer
- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)params
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))reply {
    if (!frame.isMainFrame || ![frame.request.URL.host isEqual:self.serviceURL.host] ||
        ![frame.request.URL.port isEqual:self.serviceURL.port]) { reply(nil); return; }
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowedContentTypes = @[UTTypeMovie, UTTypeAudio];
    [panel beginSheetModalForWindow:view.window completionHandler:^(NSModalResponse result) {
        reply(result == NSModalResponseOK ? panel.URLs : nil);
    }];
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    if (action.targetFrame && !action.targetFrame.isMainFrame) { decision(WKNavigationActionPolicyAllow); return; }
    if ([url.scheme isEqual:self.serviceURL.scheme] && [url.host isEqual:self.serviceURL.host] &&
        [url.port isEqual:self.serviceURL.port]) {
        if (action.navigationType == WKNavigationTypeLinkActivated && [url.path hasPrefix:@"/api/video-exports/"]) {
            [[NSWorkspace sharedWorkspace] openURL:url];
            decision(WKNavigationActionPolicyCancel);
        } else {
            decision(WKNavigationActionPolicyAllow);
        }
        return;
    }
    if (action.navigationType == WKNavigationTypeLinkActivated && [url.scheme isEqual:@"https"])
        [[NSWorkspace sharedWorkspace] openURL:url];
    decision(WKNavigationActionPolicyCancel);
}
@end

void *CreatePlayer(const char *url) {
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    if (@available(macOS 12.3, *)) config.preferences.elementFullscreenEnabled = YES;
    TranscriptPlayer *view = [[TranscriptPlayer alloc] initWithFrame:NSZeroRect configuration:config];
    view.serviceURL = [NSURL URLWithString:[NSString stringWithUTF8String:url]];
    view.navigationDelegate = view;
    view.UIDelegate = view;
    [view loadRequest:[NSURLRequest requestWithURL:view.serviceURL]];
    return (__bridge_retained void *)view;
}

void DestroyPlayer(void *handle) {
    TranscriptPlayer *view = (__bridge_transfer TranscriptPlayer *)handle;
    [view stopLoading];
    [view removeFromSuperview];
}

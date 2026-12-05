// A single Finder executable carrying the complete signed Avalonia application.
#import <AppKit/AppKit.h>

extern const unsigned char appZip[] __asm("section$start$__DATA_CONST$__appzip");
extern const unsigned char appZipEnd[] __asm("section$end$__DATA_CONST$__appzip");

static BOOL runTool(NSString *path, NSArray<NSString *> *args, NSError **error) {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:path];
    task.arguments = args;
    if (![task launchAndReturnError:error]) return NO;
    [task waitUntilExit];
    if (task.terminationStatus == 0) return YES;
    *error = [NSError errorWithDomain:@"TubeTranscript" code:task.terminationStatus
        userInfo:@{NSLocalizedDescriptionKey: [NSString stringWithFormat:@"%@ 結束，代碼 %d。", path.lastPathComponent, task.terminationStatus]}];
    return NO;
}

static BOOL launchApp(NSError **error) {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *cache = [files URLForDirectory:NSCachesDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:error];
    if (!cache) return NO;
    NSURL *root = [cache URLByAppendingPathComponent:@"TubeTranscript/Standalone" isDirectory:YES];
    if (![files createDirectoryAtURL:root withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:error]) return NO;
    NSURL *destination = [[root URLByAppendingPathComponent:@PACKAGE_ID] URLByAppendingPathComponent:@"TubeTranscript.app"];
    if (![files fileExistsAtPath:destination.path]) {
        NSURL *stage = [root URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
        if (![files createDirectoryAtURL:stage withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions:@0700} error:error]) return NO;
        @try {
            NSURL *zip = [stage URLByAppendingPathComponent:@"app.zip"];
            NSData *payload = [NSData dataWithBytesNoCopy:(void *)appZip length:(uintptr_t)appZipEnd - (uintptr_t)appZip freeWhenDone:NO];
            if (![payload writeToURL:zip options:0 error:error]) return NO;
            if (!runTool(@"/usr/bin/ditto", @[@"-x", @"-k", zip.path, stage.path], error)) return NO;
            NSURL *app = [stage URLByAppendingPathComponent:@"TubeTranscript.app"];
            if (!runTool(@"/usr/bin/codesign", @[@"--verify", @"--deep", @"--strict", app.path], error)) return NO;
            if (![files removeItemAtURL:zip error:error]) return NO;
            // Concurrent launches install the same complete, content-addressed bundle.
            if (![files moveItemAtURL:stage toURL:destination.URLByDeletingLastPathComponent error:error]
                && ![files fileExistsAtPath:destination.path]) return NO;
        } @finally {
            [files removeItemAtURL:stage error:nil];
        }
    }
    return runTool(@"/usr/bin/open", @[destination.path], error);
}

int main(void) {
    @autoreleasepool {
        NSError *error = nil;
        if (launchApp(&error)) return 0;
        fprintf(stderr, "TubeTranscript: %s\n", error.localizedDescription.UTF8String);
        [NSApplication sharedApplication];
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"無法開啟 TubeTranscript";
        alert.informativeText = error.localizedDescription;
        [alert runModal];
        return 1;
    }
}

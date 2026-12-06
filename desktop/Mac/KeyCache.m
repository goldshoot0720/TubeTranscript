#import <Foundation/Foundation.h>
#import <Security/Security.h>

static NSMutableDictionary *keyQuery(void) {
    NSString *appID = NSBundle.mainBundle.bundleIdentifier ?: @"local.tubetranscript.desktop";
    return [@{(__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
              (__bridge id)kSecAttrService: [appID stringByAppendingString:@".key-cache"],
              (__bridge id)kSecAttrAccount: @"AssemblyAI"} mutableCopy];
}

int ClearCachedKey(void) {
    @autoreleasepool {
        OSStatus status = SecItemDelete((__bridge CFDictionaryRef)keyQuery());
        return status == errSecItemNotFound ? errSecSuccess : status;
    }
}

int SaveCachedKey(const char *key) {
    @autoreleasepool {
        NSMutableDictionary *query = keyQuery();
        NSDictionary *values = @{(__bridge id)kSecValueData: [NSData dataWithBytes:key length:strlen(key)],
                                 (__bridge id)kSecAttrGeneric: [NSData data]};
        OSStatus status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)values);
        if (status != errSecItemNotFound) return status;
        NSMutableDictionary *item = [query mutableCopy];
        [item addEntriesFromDictionary:values];
        item[(__bridge id)kSecAttrLabel] = @"TubeTranscript – AssemblyAI";
        status = SecItemAdd((__bridge CFDictionaryRef)item, NULL);
        return status == errSecDuplicateItem
            ? SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)values) : status;
    }
}

int ReadCachedKey(char **key) {
    @autoreleasepool {
        *key = NULL;
        NSMutableDictionary *query = keyQuery();
        NSMutableDictionary *lookup = [query mutableCopy];
        lookup[(__bridge id)kSecReturnAttributes] = @YES;
        lookup[(__bridge id)kSecReturnData] = @YES;
        CFTypeRef result = NULL;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)lookup, &result);
        if (status == errSecItemNotFound) return errSecSuccess;
        if (status != errSecSuccess) return status;
        NSDictionary *item = CFBridgingRelease(result);
        NSData *deadline = item[(__bridge id)kSecAttrGeneric];
        // Upgrade an active timed entry in place, matching its revision in case of a concurrent save.
        if (deadline.length == sizeof(double)) {
            double expiresAt;
            [deadline getBytes:&expiresAt length:sizeof expiresAt];
            query[(__bridge id)kSecAttrGeneric] = deadline;
            if (expiresAt <= NSDate.date.timeIntervalSince1970) {
                status = SecItemDelete((__bridge CFDictionaryRef)query);
                return status == errSecItemNotFound ? errSecSuccess : status;
            }
            NSDictionary *permanent = @{(__bridge id)kSecAttrGeneric: [NSData data]};
            status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)permanent);
            if (status != errSecSuccess) return status == errSecItemNotFound ? errSecSuccess : status;
        }
        NSString *value = [[NSString alloc] initWithData:item[(__bridge id)kSecValueData] encoding:NSUTF8StringEncoding];
        if (!value.length) return errSecDecode;
        *key = strdup(value.UTF8String);
        return *key ? errSecSuccess : errSecAllocate;
    }
}

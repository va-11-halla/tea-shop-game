/** 平台能力接口。domain 与 core 只依赖此接口，不直接调用平台 API。 */
export interface PlatformInfo {
    readonly name: 'web' | 'wechat' | 'native' | 'unknown';
}

export function detectPlatform(): PlatformInfo {
    // 具体检测逻辑在接入微信等平台时补充，目前统一返回 unknown。
    return { name: 'unknown' };
}

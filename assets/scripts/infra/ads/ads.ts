/** 广告接口。展示时机由 core/ads 的 AdPolicy 决定，这里只负责调用平台 SDK。 */
export interface AdProvider {
    showInterstitial(): Promise<boolean>;
}

/** 未接入广告 SDK 时使用，直接返回 false，表示本次没有展示。 */
export class NullAdProvider implements AdProvider {
    async showInterstitial(): Promise<boolean> {
        return false;
    }
}

import { resources, SpriteFrame } from 'cc';

/**
 * 美术图加载。art_map.csv 的 path 相对于 assets/resources，图片经 sprite-frame 导入后
 * 子资源路径为「去掉扩展名 + /spriteFrame」。
 * 加载失败（文件缺失）记为 null，调用方据此回退到代码绘制，所以占位图与正式图都能显示。
 */
const frames = new Map<string, SpriteFrame | null>();

export function spriteFrameResourcePath(artPath: string): string {
    return `${artPath.replace(/\.png$/i, '')}/spriteFrame`;
}

/** 预加载 art_map 中的全部图片。返回的 Promise 不会 reject。 */
export function preloadArt(artMap: Readonly<Record<string, string>>): Promise<void> {
    const tasks = Object.entries(artMap).map(
        ([key, path]) =>
            new Promise<void>((resolve) => {
                resources.load(spriteFrameResourcePath(path), SpriteFrame, (err, frame) => {
                    frames.set(key, err ? null : frame);
                    resolve();
                });
            }),
    );
    return Promise.all(tasks).then(() => undefined);
}

/** 按映射 key 取图；未加载或缺失时返回 null。 */
export function artFrame(key: string): SpriteFrame | null {
    return frames.get(key) ?? null;
}

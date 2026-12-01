import { AudioClip, AudioSource, Node, resources } from 'cc';

/** 局内音效事件。素材放在 assets/resources/audio/sfx/<name>.mp3（见同目录 README）。 */
export const SFX_NAMES = ['launch', 'serve', 'miss', 'discard', 'revive', 'win', 'lose'] as const;
export type SfxName = (typeof SFX_NAMES)[number];

/**
 * 音效播放。素材缺失时静默跳过，不影响玩法；所以在没有音频文件的阶段也能正常运行。
 */
export class Sfx {
    private readonly source: AudioSource;
    private readonly clips = new Map<SfxName, AudioClip>();

    constructor(host: Node) {
        this.source = host.getComponent(AudioSource) ?? host.addComponent(AudioSource);
        this.source.playOnAwake = false;
    }

    /** 预加载全部音效；缺失的跳过。 */
    preload(): Promise<void> {
        const tasks = SFX_NAMES.map(
            (name) =>
                new Promise<void>((resolve) => {
                    resources.load(`audio/sfx/${name}`, AudioClip, (err, clip) => {
                        if (!err && clip) this.clips.set(name, clip);
                        resolve();
                    });
                }),
        );
        return Promise.all(tasks).then(() => undefined);
    }

    play(name: SfxName): void {
        const clip = this.clips.get(name);
        if (clip) this.source.playOneShot(clip, 1);
    }
}

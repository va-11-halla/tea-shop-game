/** 音乐与音效开关的状态。实际播放由 presentation 层的音频组件执行。 */
export interface AudioSettings {
    musicOn: boolean;
    sfxOn: boolean;
}

export function shouldPlayMusic(settings: AudioSettings): boolean {
    return settings.musicOn;
}

export function shouldPlaySfx(settings: AudioSettings): boolean {
    return settings.sfxOn;
}

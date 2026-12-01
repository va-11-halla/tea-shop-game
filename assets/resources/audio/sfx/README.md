# 局内音效（SFX）

`presentation/audio/Sfx.ts` 按事件名加载本目录下的音频，文件缺失时静默跳过（不影响玩法）。

| 文件名（不含扩展名） | 触发时机 |
|---|---|
| `launch` | 点篮子发料成功 |
| `serve` | 杯子飞到订单卡并结算 |
| `miss` | 订单超时错过 |
| `discard` | 垃圾桶丢弃成品 |
| `revive` | 复活成功 |
| `win` | 关卡达标 |
| `lose` | 关卡失败（目标未达成或杯子卡死） |

- 格式使用 `.mp3`，由 Cocos 导入为 AudioClip（`resources.load('audio/sfx/<name>', AudioClip)`）。
- 音效需原创，不要拷入原作（Undercooked）的音频；原作音频只作为参考，见 `design/audio-spec/`。

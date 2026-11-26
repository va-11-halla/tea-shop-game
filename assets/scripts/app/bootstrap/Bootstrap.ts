import { _decorator, Component, JsonAsset, resources } from 'cc';
import { assertValidConfig } from '../../core/config/configLoader';
import type { GameConfig } from '../../domain/config/types';

const { ccclass } = _decorator;

/** 从 resources 加载并校验运行时配置。失败时 Promise 进入 reject 状态。 */
export function loadGameConfig(): Promise<GameConfig> {
    return new Promise((resolve, reject) => {
        resources.load('configs/generated/game-config', JsonAsset, (err, asset) => {
            if (err) {
                reject(new Error(`加载配置失败：${err.message}`));
                return;
            }
            try {
                resolve(assertValidConfig(asset.json as GameConfig));
            } catch (error) {
                reject(error);
            }
        });
    });
}

/**
 * 启动入口。只负责装配，不包含玩法逻辑。
 * 配置加载完成后会把结果保存在 config 中，供后续场景读取。
 */
@ccclass('Bootstrap')
export class Bootstrap extends Component {
    config: GameConfig | null = null;

    async onLoad(): Promise<void> {
        this.config = await loadGameConfig();
    }
}

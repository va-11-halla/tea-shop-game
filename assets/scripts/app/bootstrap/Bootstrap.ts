import { _decorator, Component, JsonAsset, resources } from 'cc';
import { parseGameConfig, type RawTables } from '../../domain/config/parse';
import { assertValidConfig } from '../../core/config/configLoader';
import type { GameConfig } from '../../domain/config/types';

const { ccclass } = _decorator;

/**
 * 启动入口。负责加载运行时配置并交给后续场景。
 * 只做装配，不包含玩法逻辑。
 */
@ccclass('Bootstrap')
export class Bootstrap extends Component {
    static config: GameConfig | null = null;

    onLoad(): void {
        resources.load('configs/generated/game-config', JsonAsset, (err, asset) => {
            if (err) {
                throw new Error(`加载配置失败：${err.message}`);
            }
            Bootstrap.config = assertValidConfig(asset.json as GameConfig);
        });
    }
}

export type { RawTables };
export { parseGameConfig };

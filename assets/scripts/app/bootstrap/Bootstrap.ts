import { _decorator, Component, JsonAsset, director, resources } from 'cc';
import { assertValidConfig } from '../../core/config/configLoader';
import { I18n } from '../../core/i18n/i18n';
import { GameState } from '../../core/state/gameState';
import { parseSave, serializeSave, type SaveData } from '../../core/save/saveData';
import type { GameConfig } from '../../domain/config/types';
import { createStorage, type KeyValueStorage } from '../../infra/storage/storage';

const { ccclass } = _decorator;

const SAVE_KEY = 'tea-shop-save';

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
 * 全局服务注册表。Bootstrap 创建一次，场景通过 Bootstrap.services 取用。
 * 不放在 domain 层，因为它依赖存储与配置等运行时对象。
 */
export interface GameServices {
    config: GameConfig;
    i18n: I18n;
    state: GameState;
    storage: KeyValueStorage;
    save: SaveData;
    persist(save: SaveData): void;
}

/**
 * 启动入口。加载配置与存档，装配服务后进入 Main 场景。
 */
@ccclass('Bootstrap')
export class Bootstrap extends Component {
    static services: GameServices | null = null;

    override async onLoad(): Promise<void> {
        const config = await loadGameConfig();
        const storage: KeyValueStorage = createStorage();
        const save = parseSave(storage.getItem(SAVE_KEY));
        Bootstrap.services = {
            config,
            i18n: new I18n(config.i18n),
            state: new GameState(),
            storage,
            save,
            persist(next: SaveData) {
                storage.setItem(SAVE_KEY, serializeSave(next));
            },
        };
        Bootstrap.services.state.transitionTo('menu');
        director.emit('services-ready');
    }
}

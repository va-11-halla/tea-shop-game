import type { GameConfig } from '../../domain/config/types';
import { validateConfig } from '../../domain/config/validate';

/**
 * 运行时配置入口。generated/game-config.json 在构建前已经由 export:data 校验生成，
 * 这里再校验一次，防止手改 JSON 或版本不一致导致的错误进入游戏逻辑。
 */
export function assertValidConfig(config: GameConfig): GameConfig {
    const errors = validateConfig(config);
    if (errors.length > 0) {
        throw new Error(`游戏配置校验失败（${errors.length} 项）：\n${errors.join('\n')}`);
    }
    return config;
}

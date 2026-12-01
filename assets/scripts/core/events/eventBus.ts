/**
 * 类型安全的事件总线。Events 是「事件名 -> 载荷类型」的映射。
 * 用于 domain 与 presentation 之间解耦：domain 只 emit，presentation 只 on。
 */
type Listener = (payload: unknown) => void;

export class EventBus<Events> {
    private readonly listeners = new Map<keyof Events, Set<Listener>>();

    /** 订阅事件，返回取消订阅的函数。 */
    on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): () => void {
        const set = this.listeners.get(event) ?? new Set<Listener>();
        this.listeners.set(event, set);
        const wrapped = listener as Listener;
        set.add(wrapped);
        return () => {
            set.delete(wrapped);
        };
    }

    emit<K extends keyof Events>(event: K, payload: Events[K]): void {
        const set = this.listeners.get(event);
        if (!set) return;
        // 复制一份，避免监听器在回调中取消订阅时影响遍历。
        for (const listener of [...set]) {
            listener(payload);
        }
    }
}

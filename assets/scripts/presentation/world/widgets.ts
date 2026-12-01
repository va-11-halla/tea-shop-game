import { Color, Label, Layers, Node, Sprite, SpriteFrame, UITransform } from 'cc';

/** 在 parent 下创建一个 UI 层节点，返回节点。 */
export function createUiNode(parent: Node, name: string, x = 0, y = 0): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    node.addComponent(UITransform);
    parent.addChild(node);
    node.setPosition(x, y, 0);
    return node;
}

/** 创建一个居中的文字标签。 */
export function createLabel(parent: Node, name: string, x: number, y: number, fontSize: number): Label {
    const node = createUiNode(parent, name, x, y);
    const label = node.addComponent(Label);
    label.fontSize = fontSize;
    label.lineHeight = fontSize + 6;
    label.color = new Color(255, 255, 255, 255);
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.NONE;
    return label;
}

/** 标签池：按下标复用节点，不够时新建，多余的由调用方隐藏。 */
export function labelAt(parent: Node, pool: Label[], index: number, prefix: string, fontSize = 30): Label {
    while (pool.length <= index) {
        pool.push(createLabel(parent, `${prefix}_${pool.length}`, 0, 0, fontSize));
    }
    return pool[index];
}

/** 精灵池：按下标复用节点。 */
export function spriteAt(parent: Node, pool: Sprite[], index: number, prefix: string): Sprite {
    while (pool.length <= index) {
        const node = createUiNode(parent, `${prefix}_${pool.length}`);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        pool.push(sprite);
    }
    return pool[index];
}

/** 把精灵设置为指定图片与尺寸；图片为 null 时隐藏节点，由调用方回退到代码绘制。 */
export function showSprite(sprite: Sprite, frame: SpriteFrame | null, width: number, height: number, x: number, y: number): boolean {
    if (!frame) {
        sprite.node.active = false;
        return false;
    }
    sprite.spriteFrame = frame;
    sprite.node.setPosition(x, y, 0);
    const transform = sprite.node.getComponent(UITransform);
    if (transform) transform.setContentSize(width, height);
    sprite.node.active = true;
    return true;
}

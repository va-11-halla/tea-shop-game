import { Color, Graphics, Label, Node, Sprite } from 'cc';
import { artFrame } from '../art/ArtLibrary';
import { CONTAINER_ITEMS, CONTAINER_KINDS, type ContainerKind } from '../../domain/config/types';
import { PANTRY, POWERUP, PAUSE_BUTTON, containerCenter, pantryButtonWidth, pantryCenter, powerUpCenter, tabCenter, tabWidth } from './layout';
import { createUiNode, labelAt, showSprite, spriteAt } from './widgets';
import { ui } from '../i18n/ui';

export interface PantrySlot {
    /** 原料 id，同时也是美术映射的 key。 */
    id: string;
    name: string;
    /** 工序说明：先切 / 进哪个台多久 / 直接可用 / 本关用不到。 */
    process: string;
    /** 本关菜单是否用到；false 时置灰，点了只给提示。 */
    usable: boolean;
}

/** 分类页签。count 为 0 表示本页本关没有可用原料。 */
export interface PantryTab {
    id: string;
    /** 所属分类（拆页时同分类的几页共用）。 */
    category: string;
    name: string;
    /** 本关可用的原料数。 */
    count: number;
    /** 该分类下的槽位总数（含置灰的），用于决定页签要不要显示。 */
    total: number;
    /** 该分类被拆页时，这是第几页（1 起）。不拆页时留空。 */
    page?: number;
    /** 该分类一共几页。> 1 时页签显示「第几页 / 共几页」而不是可用数。 */
    pages?: number;
}

const SLOT_SPRITE_SIZE = 52;
const CONTAINER_SPRITE_SIZE = 56;
const TAB_TEXT_SIZE = 24;

/** 篮子配色。底下是深色台面，槽位必须比台面亮一档才看得出「这里能点」。 */
const COLORS = {
    barFill: new Color(30, 25, 21, 232),
    slotFill: new Color(76, 64, 52, 255),
    slotStroke: new Color(136, 114, 92, 255),
    slotOffFill: new Color(46, 40, 35, 255),
    slotOffStroke: new Color(74, 66, 58, 255),
    slotOffText: new Color(120, 112, 102, 255),
    slotName: new Color(246, 238, 226, 255),
    slotProcess: new Color(174, 200, 168, 255),
    containerFill: new Color(64, 54, 74, 255),
    containerStroke: new Color(176, 156, 200, 255),
    containerText: new Color(238, 232, 248, 255),
    tabActiveFill: new Color(206, 158, 92, 255),
    tabActiveText: new Color(40, 32, 26, 255),
    tabIdleFill: new Color(58, 50, 44, 255),
    tabIdleText: new Color(206, 196, 180, 255),
    tabOffFill: new Color(42, 36, 32, 255),
    tabOffText: new Color(110, 104, 96, 255),
};

/**
 * 底部台面：两只容器（碗 / 碟，数量不限）+ 当前分类页的小料，槽位上方是分类页签。
 * 只画，命中判断由 layout.ts 提供。
 */
export class PantryBar {
    private readonly graphics: Graphics;
    private readonly tabLabels: Label[] = [];
    private readonly nameLabels: Label[] = [];
    private readonly descLabels: Label[] = [];
    private readonly powerLabels: Label[] = [];
    private readonly sprites: Sprite[] = [];
    private readonly containerSprites: Sprite[] = [];
    private readonly containerLabels: Label[] = [];
    private readonly containerDescLabels: Label[] = [];
    private readonly pauseLabels: Label[] = [];

    constructor(private readonly host: Node) {
        this.graphics = createUiNode(host, 'PantryGraphics').addComponent(Graphics);
    }

    /**
     * 重画整台。
     * @param tabs 分类页签（按显示顺序）
     * @param activeTab 当前选中的页签下标
     * @param slots 当前页的小料槽
     * @param containerUsable 哪种容器本关用得到（用不到就置灰）
     */
    render(
        tabs: readonly PantryTab[],
        activeTab: number,
        slots: readonly PantrySlot[],
        containerUsable: Readonly<Record<ContainerKind, boolean>>,
    ): void {
        const g = this.graphics;
        g.clear();

        this.drawBarBackdrop(g);
        this.renderTabs(g, tabs, activeTab);
        this.renderContainers(g, containerUsable);

        const count = Math.min(slots.length, PANTRY.maxSlots);
        const width = pantryButtonWidth(count);
        slots.slice(0, count).forEach((slot, i) => {
            const center = pantryCenter(i, count);
            const left = center.x - width / 2;
            const bottom = center.y - PANTRY.height / 2;
            g.fillColor = slot.usable ? COLORS.slotFill : COLORS.slotOffFill;
            g.roundRect(left, bottom, width, PANTRY.height, 16);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = slot.usable ? COLORS.slotStroke : COLORS.slotOffStroke;
            g.roundRect(left, bottom, width, PANTRY.height, 16);
            g.stroke();

            const sprite = spriteAt(this.host, this.sprites, i, 'PantrySprite');
            // 槽宽随单页格数收缩：8 格时只有 78.9px，图标与文字都要收号，
            // 否则 52px 图标加上三字名会顶到相邻槽。
            const compact = width < 100;
            const spriteSize = Math.min(SLOT_SPRITE_SIZE, Math.round(width * 0.6));
            const hasArt = showSprite(
                sprite,
                artFrame(slot.id),
                spriteSize,
                spriteSize,
                center.x,
                center.y + (compact ? 26 : 30),
            );
            sprite.color = slot.usable ? Color.WHITE : new Color(110, 104, 96, 255);

            const nameSize = hasArt ? (compact ? 18 : 22) : compact ? 22 : 26;
            const name = labelAt(this.host, this.nameLabels, i, 'PantryLabel', nameSize);
            name.string = slot.name;
            name.fontSize = nameSize;
            name.lineHeight = nameSize + 4;
            name.color = slot.usable ? COLORS.slotName : COLORS.slotOffText;
            name.node.setPosition(center.x, center.y + (compact ? -20 : hasArt ? 0 : 12), 0);
            name.node.active = true;

            const descSize = compact ? 14 : 16;
            const desc = labelAt(this.host, this.descLabels, i, 'PantryDesc', descSize);
            desc.string = slot.process;
            desc.fontSize = descSize;
            desc.lineHeight = descSize + 4;
            desc.color = slot.usable ? COLORS.slotProcess : COLORS.slotOffText;
            desc.node.setPosition(center.x, center.y + (compact ? -42 : hasArt ? -28 : -20), 0);
            desc.node.active = true;
        });
        for (let i = count; i < this.nameLabels.length; i++) this.nameLabels[i].node.active = false;
        for (let i = count; i < this.descLabels.length; i++) this.descLabels[i].node.active = false;
        for (let i = count; i < this.sprites.length; i++) this.sprites[i].node.active = false;
    }

    /** 台面底板 + 页签区底板，让整行从深色背景里浮出来。 */
    private drawBarBackdrop(g: Graphics): void {
        const pad = 10;
        const left = (PANTRY.containerX[0] ?? -424) - PANTRY.containerWidth / 2 - pad;
        const right = PANTRY.right + pad;
        const top = PANTRY.y + PANTRY.height / 2 + pad;
        const bottom = PANTRY.tabY - PANTRY.tabHeight / 2 - pad;
        g.fillColor = COLORS.barFill;
        g.roundRect(left, bottom, right - left, top - bottom, 20);
        g.fill();
    }

    private renderTabs(g: Graphics, tabs: readonly PantryTab[], activeTab: number): void {
        const width = tabWidth(tabs.length);
        tabs.forEach((tab, i) => {
            const c = tabCenter(i, tabs.length);
            const enabled = tab.total > 0;
            const active = i === activeTab && enabled;
            g.fillColor = !enabled ? COLORS.tabOffFill : active ? COLORS.tabActiveFill : COLORS.tabIdleFill;
            g.roundRect(c.x - width / 2, c.y - PANTRY.tabHeight / 2, width, PANTRY.tabHeight, 23);
            g.fill();
            if (!enabled) {
                g.lineWidth = 1;
                g.strokeColor = new Color(70, 62, 54, 255);
                g.roundRect(c.x - width / 2, c.y - PANTRY.tabHeight / 2, width, PANTRY.tabHeight, 23);
                g.stroke();
            }

            const label = labelAt(this.host, this.tabLabels, i, 'PantryTab', TAB_TEXT_SIZE);
            label.string = enabled ? this.tabText(tab) : tab.name;
            label.fontSize = TAB_TEXT_SIZE;
            label.lineHeight = 28;
            label.color = !enabled ? COLORS.tabOffText : active ? COLORS.tabActiveText : COLORS.tabIdleText;
            label.node.setPosition(c.x, c.y, 0);
            label.node.active = true;
        });
        for (let i = tabs.length; i < this.tabLabels.length; i++) this.tabLabels[i].node.active = false;
    }

    /**
     * 页签文案：拆页的分类显示「小料 1/2」（页码比可用数更有用，同分类两页一眼区分），
     * 没拆页的分类显示「底料 4」（本关可用数）。
     */
    private tabText(tab: PantryTab): string {
        const pages = tab.pages ?? 1;
        if (pages > 1) return `${tab.name} ${tab.page ?? 1}/${pages}`;
        return `${tab.name} ${tab.count}`;
    }

    /** 两只容器槽：碗 / 碟。容器不限量，所以不显示数字，只显示「放上投料口」。 */
    private renderContainers(g: Graphics, usable: Readonly<Record<ContainerKind, boolean>>): void {
        const width = PANTRY.containerWidth;
        const bottom = PANTRY.y - PANTRY.height / 2;
        CONTAINER_KINDS.forEach((kind, i) => {
            const x = containerCenter(i).x;
            const on = usable[kind];

            g.fillColor = on ? COLORS.containerFill : new Color(48, 46, 50, 255);
            g.roundRect(x - width / 2, bottom, width, PANTRY.height, 16);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = on ? COLORS.containerStroke : new Color(92, 88, 96, 255);
            g.roundRect(x - width / 2, bottom, width, PANTRY.height, 16);
            g.stroke();

            const hasArt = showSprite(
                spriteAt(this.host, this.containerSprites, i, 'ContainerSprite'),
                artFrame(CONTAINER_ITEMS[kind]),
                CONTAINER_SPRITE_SIZE,
                CONTAINER_SPRITE_SIZE,
                x,
                PANTRY.y + 30,
            );

            const name = labelAt(this.host, this.containerLabels, i, 'ContainerLabel', 22);
            name.string = ui(`ui.world.container_${kind}`);
            name.fontSize = hasArt ? 22 : 26;
            name.lineHeight = 26;
            name.color = on ? COLORS.containerText : COLORS.slotOffText;
            name.node.setPosition(x, PANTRY.y + (hasArt ? 0 : 12), 0);
            name.node.active = true;

            const desc = labelAt(this.host, this.containerDescLabels, i, 'ContainerDesc', 16);
            desc.string = on ? ui('ui.world.container_process') : ui('ui.pantry.locked');
            desc.fontSize = 16;
            desc.lineHeight = 20;
            desc.color = on ? COLORS.slotProcess : COLORS.slotOffText;
            desc.node.setPosition(x, PANTRY.y + (hasArt ? -28 : -20), 0);
            desc.node.active = true;
        });
    }

    /** 道具按钮（加时 / 加速）。 */
    renderPowerUps(): void {
        const g = this.graphics;
        const names = [ui('ui.world.powerup_timer'), ui('ui.world.powerup_speed')];
        for (let i = 0; i < POWERUP.count; i++) {
            const c = powerUpCenter(i);
            const left = c.x - POWERUP.width / 2;
            const bottom = c.y - POWERUP.height / 2;
            g.fillColor = new Color(58, 66, 92, 255);
            g.roundRect(left, bottom, POWERUP.width, POWERUP.height, 16);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = new Color(110, 122, 160, 255);
            g.roundRect(left, bottom, POWERUP.width, POWERUP.height, 16);
            g.stroke();

            const label = labelAt(this.host, this.powerLabels, i, 'PowerLabel', 26);
            label.string = names[i];
            label.fontSize = 26;
            label.lineHeight = 32;
            label.color = new Color(214, 224, 250, 255);
            label.node.setPosition(c.x, c.y, 0);
            label.node.active = true;
        }
    }

    /** 右上角暂停按钮。 */
    renderPauseButton(): void {
        const g = this.graphics;
        const { x, y, width, height } = PAUSE_BUTTON;
        g.fillColor = new Color(58, 66, 92, 235);
        g.roundRect(x - width / 2, y - height / 2, width, height, 14);
        g.fill();

        const label = labelAt(this.host, this.pauseLabels, 0, 'PauseLabel', 28);
        label.string = ui('ui.pause.button');
        label.fontSize = 28;
        label.lineHeight = 34;
        label.color = new Color(214, 224, 250, 255);
        label.node.setPosition(x, y, 0);
        label.node.active = true;
    }
}

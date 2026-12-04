import {
    _decorator,
    Color,
    Component,
    EventTouch,
    Graphics,
    Input,
    Label,
    Layers,
    Node,
    Rect,
    resources,
    Sprite,
    SpriteFrame,
    UITransform,
    Vec3,
    input,
    view,
} from 'cc';
import { MainScene } from '../../app/scenes/MainScene';
import type { ConveyorEntry } from '../../domain/conveyor/belt';
import type { BeltItem, LevelSession } from '../../domain/level/levelSession';
import { CONTAINER_ITEMS, CONTAINER_KINDS, type ContainerKind } from '../../domain/config/types';
import { artFrame } from '../art/ArtLibrary';
import { ui } from '../i18n/ui';
import { ModalPanel } from '../popups/ModalPanel';
import { ResultOverlay, type ResultReason } from '../hud/ResultOverlay';
import { Sfx } from '../audio/Sfx';
import { beltPartArtRect } from './beltArt';
import { Workstations } from './Workstations';
import { OrderCards, type DishCardInfo } from './OrderCards';
import { PantryBar, type PantrySlot, type PantryTab } from './PantryBar';
import { resolvePantryIndex } from './pantryPages';
import {
    BELT,
    BELT_ITEM_HIT_RADIUS,
    BIN,
    CARD,
    setWorldScale,
    isoBeltPartLayout,
    PORT_POINTS,
    beltPoint,
    containerIndexAt,
    isBinDropHit,
    isBinHit,
    isPauseButtonHit,
    layoutMode,
    pantryIndexAt,
    powerUpIndexAt,
    seamSegment,
    setLayoutMode,
    setViewport,
    stationSlotAt,
    stationZonePoints,
    tabIndexAt,
    worldScaleValue,
} from './layout';
import { BELT_SEAM_STYLE } from './beltStyle';
import { STATION_ART_PATH } from './stationArt';
import type { StationRole } from '../../domain/station/workstation';
import { createLabel, createUiNode, labelAt, showSprite, spriteAt } from './widgets';

const { ccclass, property } = _decorator;

/** 正式美术资源（不走 art_map.csv，它们是场景底图而不是内容图）。 */
const SCENE_ART = {
    bgWall: 'art/scene/bg_wall/spriteFrame',
    bgFloor: 'art/scene/bg_floor/spriteFrame',
    belt: 'art/scene/belt_iso/spriteFrame',
} as const;

/**
 * 表现层模式。
 *
 * `proto` 是临时原型的全代码色块版（正交方形环）；`formal` 换正式美术
 * （等距菱形环 + 背景图 + 传送带图）。玩法逻辑与命中判定完全一致，
 * 只是「相位 → 屏幕坐标」的映射与贴图不同。两个场景各用一个值。
 */
export enum ArtMode {
    proto = 0,
    formal = 1,
}

/** 正式美术图在屏幕上的摆放（背景两片各 1080×1200，上下拼满 1080×2400）。 */
const SCENE_ART_LAYOUT = {
    bgWidth: 1080,
    bgHeight: 1200,
    bgWallY: 600,
    bgFloorY: -600,
};

/** 短提示停留时间与飘字时长。 */
const TOAST_SECONDS = 1.6;
const FLOAT_SECONDS = 0.9;
const MAX_FLOATS = 6;

/** 错过订单时屏幕边缘红闪的时长。 */
const DANGER_FLASH_SECONDS = 0.5;

/** 冰箱门转场时长。 */
const TRANSITION_SECONDS = 0.8;

/** 原料块、容器的尺寸。 */
const INGREDIENT_BLOCK = 68;
const CONTAINER_SIZE = { width: 88, height: 88 };
const BELT_ITEM_SCALE = 0.82;

/** 第一关的教程提示文案的 i18n key，按步骤显示。 */
const TUTORIAL_KEYS = ['ui.world.tutorial_1', 'ui.world.tutorial_2', 'ui.world.tutorial_3'] as const;

/** 投料失败原因对应的提示 key。 */
const INPUT_FAIL_KEYS: Record<string, string> = {
    no_order: 'ui.world.toast_not_needed',
    input_busy: 'ui.world.toast_input_busy',
    enough_on_belt: 'ui.world.toast_enough',
    no_ingredient: 'ui.world.toast_not_needed',
    use_container_slot: 'ui.world.toast_use_container',
};

/** 复活失败原因对应的提示 key。 */
const REVIVE_FAIL_KEYS = {
    not_enough_coins: 'ui.revive.not_enough_coins',
    not_failed: 'ui.revive.not_failed',
    nothing_to_recover: 'ui.revive.nothing_to_recover',
} as const;

/**
 * 端口文字标注位置。
 *
 * 原型是方形环，标注放在环内侧（四个角留给工作台），所以从端口往中心收；
 * 等距是菱形环，两个端口正好在上下顶点上，标注放到环外侧才不会压在带面上。
 */
function portLabelPos(): { input: { x: number; y: number }; output: { x: number; y: number } } {
    const input = PORT_POINTS.input;
    const output = PORT_POINTS.output;
    // 端口标注跟着带子一起缩放：带子缩小后标注还按老距离外推，会飘到台子上。
    const k = worldScaleValue();
    if (layoutMode() === 'iso') {
        return {
            input: { x: input.x, y: input.y - 56 * k },
            output: { x: output.x, y: output.y + 56 * k },
        };
    }
    return {
        input: { x: input.x, y: input.y + 78 * k },
        output: { x: output.x, y: output.y - 78 * k },
    };
}

/** 甜品颜色回退表：美术图缺位时用不同颜色区分不同甜品。 */
const DISH_COLORS = [
    new Color(176, 96, 72, 255),
    new Color(226, 178, 96, 255),
    new Color(122, 170, 148, 255),
    new Color(196, 130, 150, 255),
    new Color(150, 140, 190, 255),
    new Color(210, 200, 170, 255),
];

const PORCELAIN = new Color(238, 233, 224, 255);
const PORCELAIN_RIM = new Color(198, 210, 216, 255);

/**
 * 局内玩法世界的表现层。
 *
 * 只负责「画出来 + 接点击」，规则全部来自 domain：
 * - 底部台面：两只容器（碗 / 碟，不限量）+ 当前分类页的小料
 * - 方形传送带：投料口在下边中点，出餐口在上边中点，四角是四个工作台
 * - 工作台自动收料 / 取容器 / 组合烹饪，成品放回带子转到出餐口自动交付
 * - 美术图有则用图（ArtLibrary），没有则用代码绘制回退
 */
@ccclass('WorldView')
export class WorldView extends Component {
    @property(MainScene)
    mainScene: MainScene | null = null;

    /**
     * 正式场景开：切等距布局、加载背景与传送带图。
     *
     * 原型场景（`Main.scene`）保持 `false`，一个像素都不变；
     * 正式场景（`MainFormal.scene`）设为 `true`。两边共用同一套玩法逻辑，
     * 所以任何功能改动只要在原型里验过，正式场景自然同步。
     */
    @property({ tooltip: '正式场景开：等距布局 + 正式美术图' })
    formalArt = false;

    private bgWallSprite: Sprite | null = null;
    private bgFloorSprite: Sprite | null = null;
    /** 传送带贴图拆成前后两片：远台画在后片之前，环内台夹在两片之间。 */
    private beltBackSprite: Sprite | null = null;
    private beltFrontSprite: Sprite | null = null;
    private sceneArtHost: Node | null = null;

    private beltGraphics: Graphics | null = null;
    private flashGraphics: Graphics | null = null;
    private dragGraphics: Graphics | null = null;
    private beltSpriteHost: Node | null = null;
    private beltLabelHost: Node | null = null;
    private beltSprites: Sprite[] = [];
    private itemLabels: Label[] = [];
    private portLabels: Label[] = [];

    private orderCards: OrderCards | null = null;
    private pantryBar: PantryBar | null = null;
    private workstations: Workstations | null = null;
    private resultOverlay: ResultOverlay | null = null;
    private introModal: ModalPanel | null = null;
    private pauseModal: ModalPanel | null = null;
    private sfx: Sfx | null = null;

    private floatLabels: Label[] = [];
    private floatTimers: number[] = [];
    private floatOrigins: Vec3[] = [];
    private hintLabel: Label | null = null;
    private toastLabel: Label | null = null;
    private tutorialLabel: Label | null = null;
    private binLabel: Label | null = null;

    /** 小料台当前页签下标，切换分类用。 */
    private pantryTabIndex = 0;

    /** 正被拖着的那一件（按物品本身记，不记格子）与手指当前位置。 */
    private dragItem: BeltItem | null = null;
    private dragPoint: Vec3 | null = null;

    private toastTimer = 0;
    private flashTimer = 0;
    private lastStatus = 'playing';
    /** 转场剩余时间；> 0 时画冰箱门并遮挡操作。 */
    private transitionTimer = 0;
    /** 是否在本关刚开始时播放过转场（开新局才播，结算后回场不重复）。 */
    private transitionPlayed = false;
    private tutorialStep = 0;

    /**
     * 把自己排到 Hud 之前。
     *
     * Canvas 的兄弟顺序是 `World → Hud → Popups → WorldView`，WorldView 排在最后，
     * 名单下所有节点都画在 Hud 之上。原型场景只画带子和工位，看不出问题；
     * 正式场景往里加了一整套铺满 1080×2400 的背景图，直接把 Hud 的四行数字
     * （收入 / 目标 / 容器 / 剩余时间）整个盖住，屏幕上只剩右下角那个暂停按钮。
     *
     * 挪到 Hud 那一格之后顺序变成 `World → WorldView → Hud → Popups`，
     * HUD 压在背景之上，弹窗仍在最上层。
     */
    private ensureBehindHud(): void {
        const parent = this.node.parent;
        const hud = parent ? parent.getChildByName('Hud') : null;
        if (!hud || hud === this.node) return;
        const mine = this.node.getSiblingIndex();
        const theirs = hud.getSiblingIndex();
        if (theirs < mine) this.node.setSiblingIndex(theirs);
    }

    override onLoad(): void {
        this.ensureBehindHud();
        this.ensureSelfLayout();
        if (!this.mainScene) {
            const scene = this.node.scene;
            this.mainScene = scene ? scene.getComponentInChildren(MainScene) : null;
        }

        // 布局模式必须在任何几何计算之前定下来：STATION_LAYOUT / PORT_POINTS
        // 与命中判定全都从它派生，晚一步就会「画在新位置、判定还在老位置」。
        // 显式写两种模式：编辑器里来回切场景时，模块级状态会被上一次预览污染。
        setLayoutMode(this.formalArt ? 'iso' : 'proto');

        // 缩放也要在任何几何落位之前定下来：带子贴图的尺寸、端口标注的外推距离
        // 都在创建节点那一刻读它，晚一步就得再把所有节点重摆一遍。
        this.syncWorldScale();

        // 节点创建顺序即绘制顺序：背景 → 带子图形 → 精灵 → 文字 → 弹窗。
        if (this.formalArt) this.createSceneArt();

        this.beltGraphics = this.createGraphicsNode('BeltGraphics');
        this.beltSpriteHost = createUiNode(this.node, 'BeltSpriteHost');
        this.beltLabelHost = createUiNode(this.node, 'BeltLabelHost');
        this.orderCards = new OrderCards(createUiNode(this.node, 'CardsHost'));
        this.pantryBar = new PantryBar(createUiNode(this.node, 'PantryHost'));
        this.flashGraphics = this.createGraphicsNode('DangerFlash');
        // 拖动物品的幽灵画在最上层：跟手指走，松手在垃圾桶上就丢掉。
        this.dragGraphics = this.createGraphicsNode('DragGhost');

        const portLabelHost = this.beltLabelHost;
        const portPos = portLabelPos();
        this.portLabels = [
            createLabel(portLabelHost, 'PortInput', portPos.input.x, portPos.input.y, 26),
            createLabel(portLabelHost, 'PortOutput', portPos.output.x, portPos.output.y, 26),
        ];
        // 正式场景的地板是浅米色，浅灰字会糊在上面；换成深棕才压得住。
        const portColor = this.formalArt ? new Color(96, 72, 52, 255) : new Color(200, 190, 170, 255);
        for (const label of this.portLabels) label.color = portColor;

        // 出餐卡下沿在 CARD.y - CARD.height/2 = 481，提示文字要留在它下方。
        this.hintLabel = this.makeLabel('RecipeHint', 0, 420, 30);
        this.toastLabel = this.makeLabel('Toast', 0, 454, 34);
        this.toastLabel.color = new Color(246, 206, 120, 255);
        this.toastLabel.node.active = false;
        this.tutorialLabel = this.makeLabel('TutorialHint', 0, 386, 32);
        this.tutorialLabel.color = new Color(246, 226, 170, 255);
        this.tutorialLabel.node.active = false;
        this.binLabel = this.makeLabel('BinLabel', BIN.x, BIN.y, 24);
        this.binLabel.color = new Color(220, 244, 228, 255);

        this.workstations = this.node.getComponent(Workstations) ?? this.node.addComponent(Workstations);
        this.workstations.init();
        // 远台要塞进场景底图里、传送带后片之前；近台夹在带子前后两片之间。
        if (this.sceneArtHost) {
            this.workstations.mountHosts(
                this.sceneArtHost,
                this.beltBackSprite?.node ?? null,
                this.beltFrontSprite?.node ?? null,
            );
        }
        this.loadStationArt();

        this.resultOverlay = this.node.getComponent(ResultOverlay) ?? this.node.addComponent(ResultOverlay);
        this.resultOverlay.init();

        this.introModal = new ModalPanel(this.node, 'IntroModal');
        this.pauseModal = new ModalPanel(this.node, 'PauseModal');
        this.sfx = new Sfx(this.node);
        void this.sfx.preload();

        this.refreshStaticLabels();
        input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
        input.on(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        input.on(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /**
     * 静态文案（端口名、垃圾桶）依赖 i18n 表，而 i18n 由 Bootstrap 异步装配。
     * onLoad 时刻可能还没就绪，所以这里做幂等刷新：取不到就保持原样，下一帧再试。
     */
    private refreshStaticLabels(): void {
        const set = (label: Label | null, key: string) => {
            if (!label) return;
            const text = ui(key);
            if (label.string !== text) label.string = text;
        };
        set(this.portLabels[0] ?? null, 'ui.world.port_input');
        set(this.portLabels[1] ?? null, 'ui.world.port_output');
        set(this.binLabel, 'ui.world.bin');
    }

    private ensureSelfLayout(): void {
        let transform = this.node.getComponent(UITransform);
        if (!transform) transform = this.node.addComponent(UITransform);
        const size = transform.contentSize;
        if (size.width <= 0 || size.height <= 0) {
            transform.setContentSize(1080, 1920);
        }
        this.node.layer = Layers.Enum.UI_2D;
    }

    /** 上一次同步时的可视宽度，用来发现「换机型 / 转屏 / 拉窗口」。 */
    private lastViewWidth = 0;

    /**
     * 按屏幕比例决定「传送带 + 四张台子 + 带上的物品」这一整块的缩放。
     *
     * 只开了 `fitHeight`，所以高永远 1920，可视宽度 = 1920 × 宽高比：
     * 16:9 是 1080（半宽 540，富余），19.5:9 掉到 886（半宽 443，正好贴住台子最外侧 443），
     * 21:9 只剩 823（半宽 411，切掉 30 多像素），折叠屏外屏更糟。
     *
     * 处理办法**不是**把台子往带子上塞 —— 台子必须贴着带子站，这是存取区、
     * 接触相位、槽位判定共同依赖的关系，挪近了画面对、玩法就不对了。
     * 正确做法是把整个世界当一个整体等比缩小：所有坐标本来就以环心为原点算的，
     * 乘一个 k 之后带子、台子、物品、分格线的相对位置一个像素都没变。
     *
     * 原型场景（`proto`）强制 k = 1，一个像素都不动。
     *
     * 注意编辑器预览拿不到真实机型比例：它的画布固定按设计分辨率 1080×1920 出图，
     * `getVisibleSize()` 永远报 1080，所以预览里 k 恒为 1。窄屏效果要看
     * `npx tsx tools/dev/preview-iso.ts [秒] [可视宽度]` 出的对照图，或者装到真机上验。
     */
    private syncWorldScale(): void {
        const width = view.getVisibleSize().width;
        if (Math.abs(width - this.lastViewWidth) < 0.5) return;
        this.lastViewWidth = width;
        const before = worldScaleValue();
        // proto 场景固定 k = 1：那是原型，一个像素都不该动。
        if (layoutMode() === 'iso') setViewport(width);
        else setWorldScale(1);
        if (worldScaleValue() === before) return;
        // 只创建一次的节点不会自己跟着缩放重摆，必须显式再来一遍。
        this.layoutBeltArt();
        this.layoutPortLabels();
    }

    /**
     * 正式美术层：背景两片 + 传送带图。
     *
     * 这三张图是「场景底图」，不是 `art_map.csv` 里的内容图，所以直接走 `resources.load`。
     * 加载失败时只打日志、不抛错：原型那套代码绘制仍然兜底，画面不会整片黑。
     *
     * 背景必须切成上下两片：单片 1080×2400 超过默认纹理上限 2048，会被自动压成一半分辨率。
     */
    private createSceneArt(): void {
        const host = createUiNode(this.node, 'SceneArt');
        this.sceneArtHost = host;

        const make = (name: string, x: number, y: number, w: number, h: number): Sprite => {
            const node = createUiNode(host, name, x, y);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            const transform = node.getComponent(UITransform);
            if (transform) transform.setContentSize(w, h);
            return sprite;
        };

        const L = SCENE_ART_LAYOUT;
        this.bgWallSprite = make('BgWall', 0, L.bgWallY, L.bgWidth, L.bgHeight);
        this.bgFloorSprite = make('BgFloor', 0, L.bgFloorY, L.bgWidth, L.bgHeight);

        // 传送带图带一圈投影留白，位置要按「带体中心」倒算，不能直接摆在带心。
        // 拆成前后两片：后片先画（远台也在它之前），前片后画（盖住环内台的台脚）。
        const back = isoBeltPartLayout('back');
        const front = isoBeltPartLayout('front');
        this.beltBackSprite = make('BeltArtBack', 0, 0, back.size.width, back.size.height);
        this.beltFrontSprite = make('BeltArtFront', 0, 0, front.size.width, front.size.height);
        this.layoutBeltArt();

        this.loadSceneArt();
    }

    /**
     * 摆传送带贴图：让图内的走道中心线落在环心上，并按当前整体缩放改尺寸。
     *
     * 这个节点只创建一次，之后就不再经过 layout 里的坐标函数了 —— 所以窄屏缩放时
     * 必须显式重摆。漏了它的表现是「带子还是原来大小、台子和物品缩了」，
     * 看起来像台子陷进带子里，其实只是两套坐标没同步。
     */
    private layoutBeltArt(): void {
        const place = (sprite: Sprite | null, part: 'back' | 'front') => {
            if (!sprite) return;
            // 位置和尺寸都已经是缩放后的值（`layout.isoBeltPartLayout` 里套过了），这里不要再乘。
            const { pos, size } = isoBeltPartLayout(part);
            sprite.node.setPosition(pos.x, pos.y, 0);
            const transform = sprite.node.getComponent(UITransform);
            if (transform) transform.setContentSize(size.width, size.height);
        };
        place(this.beltBackSprite, 'back');
        place(this.beltFrontSprite, 'front');
    }

    /** 端口标注同理：位置由 `portLabelPos` 算，缩放变了要重摆。 */
    private layoutPortLabels(): void {
        const pos = portLabelPos();
        this.portLabels[0]?.node.setPosition(pos.input.x, pos.input.y, 0);
        this.portLabels[1]?.node.setPosition(pos.output.x, pos.output.y, 0);
    }

    private loadSceneArt(): void {
        const apply = (path: string, sprite: Sprite | null): void => {
            if (!sprite) return;
            resources.load(path, SpriteFrame, (err, frame) => {
                if (err || !frame) {
                    console.warn(`[WorldView] 场景图加载失败：${path}`, err);
                    return;
                }
                sprite.spriteFrame = frame;
            });
        };
        apply(SCENE_ART.bgWall, this.bgWallSprite);
        apply(SCENE_ART.bgFloor, this.bgFloorSprite);

        // 传送带一张图拆成前后两片：两片共用同一张纹理，只是 rect 不同。
        // Cocos 的 SpriteFrame.rect 以纹理**左下角**为原点（见 `beltPartArtRect` 的注释）。
        resources.load(SCENE_ART.belt, SpriteFrame, (err, frame) => {
            if (err || !frame) {
                console.warn(`[WorldView] 场景图加载失败：${SCENE_ART.belt}`, err);
                return;
            }
            const part = (side: 'back' | 'front'): SpriteFrame => {
                const cut = beltPartArtRect('back').height;
                const base = frame.rect;
                // 以加载到的帧 rect 为基准（这张图 trimType=none，正好是整图），
                // 上方片在纹理坐标里从 frame.y + h - cut 起。
                const rect =
                    side === 'back'
                        ? new Rect(base.x, base.y + base.height - cut, base.width, cut)
                        : new Rect(base.x, base.y, base.width, base.height - cut);
                const sliced = new SpriteFrame();
                sliced.texture = frame.texture;
                sliced.rect = rect;
                sliced.packable = false;
                return sliced;
            };
            if (this.beltBackSprite) this.beltBackSprite.spriteFrame = part('back');
            if (this.beltFrontSprite) this.beltFrontSprite.spriteFrame = part('front');
        });
    }

    /**
     * 四张料理台美术。和场景底图一样直接走 `resources.load`：
     * 它们是场景道具、不是 `art_map.csv` 里的内容图。
     *
     * 每张图到了就立刻推给 Workstations，不用等四张齐 —— 否则某一张 404 会让
     * 四个台子一起变回旧面板，很难看出是哪张图的问题。
     */
    private loadStationArt(): void {
        const roles: StationRole[] = ['prepare', 'stove', 'fryer', 'boiler'];
        const frames: Partial<Record<StationRole, SpriteFrame | null>> = {};
        for (const role of roles) {
            resources.load(`${STATION_ART_PATH[role]}/spriteFrame`, SpriteFrame, (err, frame) => {
                if (err || !frame) console.warn(`[WorldView] 料理台美术加载失败：${role}`, err);
                frames[role] = err || !frame ? null : frame;
                this.workstations?.setStationArt({ ...frames });
            });
        }
    }

    override onDestroy(): void {
        input.off(Input.EventType.TOUCH_START, this.onTouchStart, this);
        input.off(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        input.off(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    override update(deltaSeconds: number): void {
        const dt = Math.min(deltaSeconds, 0.05);
        const scene = this.mainScene;

        // 转屏 / 换机型 / 拖窗口都会改可视宽度；读的是缓存值，只比较一个浮点数。
        this.syncWorldScale();

        this.updateFloats(dt);
        this.updateToast(dt);
        this.updateTransition(dt);
        this.consumeMissedOrders();
        this.consumeServed();
        this.syncModals();
        this.drawDangerFlash(dt);

        this.drawBelt();
        this.drawDragGhost();
        this.orderCards?.render(
            this.session ? this.session.openOrders : [],
            (dishId) => this.dishCardInfo(dishId),
            (dishId) => this.dishPatience(dishId),
        );
        this.drawPantry();
        this.drawHint();
        this.drawTutorial();
        this.drawTransition();
        this.workstations?.render(this.session?.stationList ?? [], this.session ? this.session.activeRoles : new Set());
        this.syncResult();
        if (scene) this.refreshStaticLabels();
    }

    private get session(): LevelSession | null {
        return this.mainScene?.current ?? null;
    }

    // ---------------------------------------------------------------- 弹窗

    /** 开场目标弹窗：转场结束后、玩家点「开始营业」前显示。暂停弹窗由玩家主动打开。 */
    private syncModals(): void {
        const scene = this.mainScene;
        const session = this.session;
        if (!scene || !session) return;
        const intro = this.introModal;
        if (intro && !this.resultOverlay?.isVisible) {
            const shouldShowIntro = scene.needsIntro && scene.status === 'playing' && this.transitionTimer <= 0;
            if (shouldShowIntro && !intro.isVisible) {
                const menu = session.level.menu
                    .filter((id, index, all) => all.indexOf(id) === index)
                    .map((dishId) => this.dishName(dishId))
                    .join('、');
                intro.show({
                    title: scene.levelName,
                    lines: [
                        ui('ui.intro.target', { amount: scene.targetMoney }),
                        ui('ui.intro.menu', { menu }),
                        ui('ui.intro.hint'),
                    ],
                    buttons: [{ id: 'start', label: ui('ui.intro.start') }],
                });
            } else if (!shouldShowIntro && intro.isVisible) {
                intro.hide();
            }
        }
    }

    private openPause(): void {
        const scene = this.mainScene;
        if (!scene || !this.pauseModal) return;
        scene.pause();
        this.pauseModal.show({
            title: ui('ui.pause.title'),
            lines: [],
            buttons: [
                { id: 'resume', label: ui('ui.pause.resume') },
                { id: 'restart', label: ui('ui.pause.restart') },
            ],
        });
    }

    // ---------------------------------------------------------------- 转场与教程

    private updateTransition(dt: number): void {
        if (this.transitionTimer > 0) {
            this.transitionTimer = Math.max(0, this.transitionTimer - dt);
            return;
        }
        if (this.session && !this.transitionPlayed && this.lastStatus === 'playing') {
            this.transitionPlayed = true;
            this.transitionTimer = TRANSITION_SECONDS;
        }
    }

    /** 冰箱门转场：两扇门向两侧打开。 */
    private drawTransition(): void {
        if (this.transitionTimer <= 0) return;
        const g = this.flashGraphics;
        if (!g) return;
        const progress = 1 - this.transitionTimer / TRANSITION_SECONDS;
        const open = Math.min(1, progress * 1.4);
        const halfW = 540 * (1 - open);
        g.fillColor = new Color(210, 224, 232, 255);
        if (halfW > 0.5) {
            g.rect(-540, -960, halfW, 1920);
            g.fill();
            g.rect(540 - halfW, -960, halfW, 1920);
            g.fill();
            g.lineWidth = 6;
            g.strokeColor = new Color(120, 140, 150, 255);
            g.moveTo(0, -960);
            g.lineTo(0, 960);
            g.stroke();
        }
    }

    /** 教程提示：第一关前几步显示引导文案，临时提示（toast）优先。 */
    private drawTutorial(): void {
        const label = this.tutorialLabel;
        if (!label) return;
        const key = this.mainScene?.levelNumber === 1 ? TUTORIAL_KEYS[this.tutorialStep] : undefined;
        if (!key || this.toastTimer > 0) {
            label.node.active = false;
            return;
        }
        label.string = ui(key);
        label.node.active = true;
    }

    // ---------------------------------------------------------------- 点击与拖动

    /** 屏幕坐标 → 本节点局部坐标。 */
    private toLocal(event: EventTouch): Vec3 | null {
        const transform = this.node.getComponent(UITransform);
        if (!transform) return null;
        const touch = event.getUILocation();
        return transform.convertToNodeSpaceAR(new Vec3(touch.x, touch.y, 0));
    }

    /** 有没有弹窗正在吞点击（拖动也不能在弹窗上起手）。 */
    private isModalBlocking(): boolean {
        return Boolean(this.introModal?.isVisible || this.pauseModal?.isVisible || this.resultOverlay?.isVisible);
    }

    /** 手指落点压在带上的哪一件东西上；没有返回 null。 */
    private beltEntryAt(x: number, y: number): ConveyorEntry<BeltItem> | null {
        const session = this.session;
        if (!session) return null;
        let best: ConveyorEntry<BeltItem> | null = null;
        // 命中圈跟着缩：物品在窄屏上只有 68×0.8 大，还按 46 判定会「点空白也能拖到东西」。
        let bestDistance = BELT_ITEM_HIT_RADIUS * worldScaleValue();
        for (const entry of session.beltEntries) {
            const point = beltPoint(entry.phase);
            const distance = Math.hypot(x - point.x, y - point.y);
            if (distance <= bestDistance) {
                bestDistance = distance;
                best = entry;
            }
        }
        return best;
    }

    /**
     * 按住带上的一件东西，进入「拖动」状态。
     *
     * 记的是**物品本身**而不是格子下标：拖的这几百毫秒里带子还在转，
     * 同一格可能已经被工作台收走或换成了别的，按格子丢会丢错东西。
     */
    private onTouchStart(event: EventTouch): void {
        this.dragItem = null;
        this.dragPoint = null;
        if (this.isModalBlocking()) return;
        const session = this.session;
        if (!session || session.status !== 'playing' || !this.mainScene?.isRunning) return;
        const local = this.toLocal(event);
        if (!local) return;
        const entry = this.beltEntryAt(local.x, local.y);
        if (!entry) return;
        this.dragItem = entry.item;
        this.dragPoint = local;
    }

    private onTouchMove(event: EventTouch): void {
        if (!this.dragItem) return;
        const local = this.toLocal(event);
        if (local) this.dragPoint = local;
    }

    /** 触摸被系统打断（来电、切后台）：拖动直接取消，物品留在带上。 */
    private onTouchCancel(): void {
        this.dragItem = null;
        this.dragPoint = null;
    }

    private onTouchEnd(event: EventTouch): void {
        const local = this.toLocal(event);
        if (!local) return;
        const scene = this.mainScene;

        // 拖动收尾优先：松手在垃圾桶上就丢掉被拖的那一件，否则原样留在带上（拖动本身不改局面）。
        const dragged = this.dragItem;
        if (dragged) {
            this.dragItem = null;
            this.dragPoint = null;
            if (!isBinDropHit(local.x, local.y)) return;
            if (scene?.discardBeltItem(dragged)) {
                this.sfx?.play('discard');
                this.toast(ui('ui.world.toast_discarded'));
            } else {
                this.toast(ui('ui.world.toast_no_finished'));
            }
            return;
        }

        // 弹窗优先：显示中时吞掉所有其它点击。
        if (this.introModal?.isVisible) {
            if (this.introModal.hitButton(local.x, local.y) === 'start') {
                scene?.startLevel();
                this.introModal.hide();
            }
            return;
        }
        if (this.pauseModal?.isVisible) {
            const id = this.pauseModal.hitButton(local.x, local.y);
            if (id === 'resume') {
                scene?.resume();
                this.pauseModal.hide();
            } else if (id === 'restart') {
                this.pauseModal.hide();
                this.clearLevelVisuals();
                scene?.restartLevel();
            }
            return;
        }

        if (this.resultOverlay?.isVisible) {
            if (this.resultOverlay.isReviveButton(local.x, local.y)) {
                const outcome = scene?.revive();
                if (outcome?.ok) {
                    this.sfx?.play('revive');
                    this.clearLevelVisuals();
                    this.toast(ui('ui.revive.ok'));
                } else if (outcome && !outcome.ok) {
                    this.toast(ui(REVIVE_FAIL_KEYS[outcome.reason]));
                }
                return;
            }
            if (this.resultOverlay.isActionButton(local.x, local.y)) this.onResultAction();
            return;
        }

        const session = this.session;
        if (!session || session.status !== 'playing' || !scene?.isRunning) return;

        if (isPauseButtonHit(local.x, local.y)) {
            this.openPause();
            return;
        }

        // 垃圾桶：点一下仍然有效（自动挑一件最没用的丢掉），不用拖也能清场。
        if (isBinHit(local.x, local.y)) {
            if (scene.discardFromBelt()) {
                this.sfx?.play('discard');
                this.toast(ui('ui.world.toast_discarded'));
            } else {
                this.toast(ui('ui.world.toast_no_finished'));
            }
            return;
        }

        if (this.hitPowerUp(local.x, local.y)) return;
        if (this.hitPantryTab(local.x, local.y)) return;
        if (this.hitStationSlot(local.x, local.y)) return;
        if (this.hitContainer(local.x, local.y)) return;
        if (this.hitPantry(local.x, local.y)) return;
    }

    /**
     * 工作台的工作区：点一下做好的甜品把它放回传送带；点一下焦掉的把它清出槽位。
     * 这两种都是玩家必须动手的节拍 —— 槽位不空，新的容器就上不了台。
     */
    private hitStationSlot(x: number, y: number): boolean {
        const hit = stationSlotAt(x, y);
        if (!hit) return false;
        const scene = this.mainScene;
        const session = this.session;
        if (!scene || !session) return true;

        const station = session.stationOf(hit.role);
        const slot = station ? station.slotAt(hit.index) : null;
        if (!slot) {
            this.toast(ui('ui.world.toast_slot_empty'));
            return true;
        }

        if (slot.state === 'ready') {
            const result = scene.collectFromStation(hit.role, hit.index);
            if (result === 'ok') {
                this.sfx?.play('serve');
                this.toast(ui('ui.world.toast_collected'));
            } else if (result === 'no_room') {
                this.toast(ui('ui.world.toast_belt_full'));
            } else {
                this.toast(ui('ui.world.toast_not_ready'));
            }
            return true;
        }

        if (slot.state === 'burnt') {
            if (scene.discardStationSlot(hit.role, hit.index)) {
                this.sfx?.play('discard');
                this.toast(ui('ui.world.toast_burnt_cleared'));
            }
            return true;
        }

        this.toast(ui('ui.world.toast_cooking'));
        return true;
    }

    /**
     * 小料台页签：切换分类 / 翻页。
     *
     * 只要这一页有槽位就一定翻过去 —— 本关用不到的料是「置灰但仍然看得到」的，
     * 玩家翻页看到一排灰格子和「本关用不到」，比点了没反应清楚得多。
     * 之前这里是「整类都用不到就不翻页、只弹一句提示」，配上拆页后的
     * 「小料 1/2」页签，点下去完全没反应，看起来就像页签坏了。
     *
     * 只有真正空页（这一页一个槽位都没有，页签也是灰的）不响应。
     */
    private hitPantryTab(x: number, y: number): boolean {
        const pages = this.mainScene?.pantryPages ?? [];
        const index = tabIndexAt(x, y, pages.length);
        if (index < 0) return false;
        const page = pages[index];
        if (!page) return true;
        if (page.items.length === 0) {
            this.toast(ui('ui.pantry.empty'));
            return true;
        }
        if (index !== this.pantryTabIndex) {
            this.pantryTabIndex = index;
            this.sfx?.play('launch');
        }
        // 整类都用不到：照样翻页，但补一句提示，免得玩家以为是自己点错了。
        const usableInCategory = pages
            .filter((p) => p.category === page.category)
            .reduce((sum, p) => sum + p.items.filter((item) => item.usable).length, 0);
        if (usableInCategory === 0) this.toast(ui('ui.pantry.empty'));
        return true;
    }

    private toast(message: string): void {
        if (this.toastLabel) {
            this.toastLabel.string = message;
            this.toastLabel.node.active = true;
        }
        this.toastTimer = TOAST_SECONDS;
    }

    /** 底部小料槽：本关菜单用不到的原料置灰，点了只给提示，不往传送带上扔。 */
    private hitPantry(x: number, y: number): boolean {
        const slots = this.pantrySlots();
        const index = pantryIndexAt(x, y, slots.length);
        if (index < 0) return false;
        const scene = this.mainScene;
        if (!scene) return true;
        const slot = slots[index];
        if (!slot) return true;
        if (!slot.usable) {
            this.toast(ui('ui.pantry.locked'));
            return true;
        }

        const result = scene.launchIngredient(slot.id);
        if (result.ok) {
            this.sfx?.play('launch');
            this.advanceTutorial();
        } else {
            this.toast(ui(INPUT_FAIL_KEYS[result.reason ?? 'no_order']));
        }
        return true;
    }

    /** 容器槽：放一只碗 / 碟上带。容器不限量，用不到的类型置灰。 */
    private hitContainer(x: number, y: number): boolean {
        const index = containerIndexAt(x, y);
        if (index < 0) return false;
        const scene = this.mainScene;
        if (!scene) return true;
        const kind = CONTAINER_KINDS[index];
        if (!kind) return true;
        if (!(scene.containerUsable[kind] ?? false)) {
            this.toast(ui('ui.pantry.locked'));
            return true;
        }
        const result = scene.dispenseContainer(kind);
        if (result.ok) {
            this.sfx?.play('launch');
            this.advanceTutorial();
        } else {
            this.toast(ui(INPUT_FAIL_KEYS[result.reason ?? 'no_order']));
        }
        return true;
    }

    private advanceTutorial(): void {
        if (this.tutorialStep === 0) this.tutorialStep = 1;
        if (this.transitionTimer > 0) this.transitionTimer = 0;
    }

    /** 道具按钮：加时 / 加速。 */
    private hitPowerUp(x: number, y: number): boolean {
        const index = powerUpIndexAt(x, y);
        if (index < 0) return false;
        if (index === 0) {
            const ok = this.mainScene?.useTimerReset() ?? false;
            this.toast(ui(ok ? 'ui.world.toast_timer_ok' : 'ui.world.toast_timer_none'));
        } else {
            this.mainScene?.useQuickBelt();
            this.toast(ui('ui.world.toast_speed'));
        }
        return true;
    }

    // ---------------------------------------------------------------- 关卡状态

    /** 自动出餐的飘字与音效。 */
    private consumeServed(): void {
        const scene = this.mainScene;
        if (!scene) return;
        for (const served of scene.drainServed()) {
            const p = beltPoint(served.phase);
            this.sfx?.play('serve');
            this.spawnFloat(p.x, p.y - 70, `+${served.reward}`, new Color(246, 210, 128, 255));
        }
    }

    private syncResult(): void {
        const scene = this.mainScene;
        if (!scene) return;
        const status = scene.status;
        if (status === this.lastStatus) return;
        this.lastStatus = status;

        if (status === 'playing') {
            this.resultOverlay?.hide();
            return;
        }
        this.sfx?.play(status === 'win' ? 'win' : 'lose');
        const reward = status === 'win' ? scene.spinReward() : undefined;
        this.resultOverlay?.show(status as ResultReason, {
            earned: scene.earned,
            target: scene.targetMoney,
            missed: scene.missedCount,
            levelName: scene.levelName,
            levelNumber: scene.levelNumber,
            hasNext: scene.hasNextLevel,
            revivePrice: status === 'win' || !scene.canRevive ? undefined : scene.revivePrice,
            reward: reward ? { base: reward.base, multiplier: reward.multiplier, total: reward.total } : undefined,
        });
    }

    private onResultAction(): void {
        const scene = this.mainScene;
        if (!scene) return;

        if (scene.status === 'win') {
            this.clearLevelVisuals();
            if (scene.hasNextLevel) {
                scene.nextLevel();
            } else {
                scene.restartCampaign();
            }
            return;
        }
        this.clearLevelVisuals();
        scene.restartLevel();
    }

    private clearLevelVisuals(): void {
        this.toastTimer = 0;
        this.flashTimer = 0;
        this.tutorialStep = 0;
        if (this.toastLabel) this.toastLabel.node.active = false;
        this.resultOverlay?.hide();
        this.lastStatus = 'playing';
    }

    // ---------------------------------------------------------------- 绘制

    private drawBelt(): void {
        const g = this.beltGraphics;
        if (!g) return;
        g.clear();

        const formal = layoutMode() === 'iso';
        const { cx, cy, half, trackWidth } = BELT;

        // 原型：整条带子用代码画方框。正式场景的带体来自美术图，这里一笔都不该画，
        // 否则方框会浮在等距菱形上面。
        if (!formal) {
            g.lineWidth = trackWidth;
            g.strokeColor = new Color(46, 40, 36, 255);
            g.rect(cx - half, cy - half, half * 2, half * 2);
            g.stroke();

            g.lineWidth = 3;
            g.strokeColor = new Color(88, 80, 72, 255);
            const inner = half - trackWidth / 2 + 10;
            g.rect(cx - inner, cy - inner, inner * 2, inner * 2);
            g.stroke();
        }

        // 槽位底座（随带子转动）。正式场景改画「分格线」：整条带子是一个环，
        // 把贴图整体平移会在四个转角处错位，所以分格线按相位重画，天然跟着物品走。
        //
        // 顺序有讲究：存取区是 30px 宽的半透明暖色描边、端口是一块实心色块，
        // 先画它们、最后画分格线。反过来画的话，一条 3.4px 的缝被 30px 半透明的
        // 暖色压过去，对比度掉一半，看起来就是「线断成几截、格子数不对」。
        const session = this.session;
        if (session) {
            if (!formal) {
                for (let slot = 0; slot < session.belt.slotCount; slot++) {
                    const point = beltPoint(session.belt.phaseOf(slot));
                    g.fillColor = new Color(64, 57, 51, 255);
                    g.circle(point.x, point.y, BELT.slotRadius);
                    g.fill();
                }
            }
            this.drawStationZones(g, session);
        }

        // 两个端口：投料口绿色，出餐口金色。
        this.drawPortMarker(g, PORT_POINTS.input, new Color(120, 200, 140, 255));
        this.drawPortMarker(g, PORT_POINTS.output, new Color(232, 176, 92, 255));

        // 分格线最后画：它是带面上的一刀刻痕，不能被任何带面装饰盖住。
        if (session && formal) this.drawBeltSeams(g, session);

        let spriteIndex = 0;
        let labelIndex = 0;
        // 带上的物品跟着整块世界一起缩，否则窄屏下会「带子小了、货还是那么大」。
        const k = worldScaleValue();
        if (session) {
            for (const entry of session.beltEntries) {
                // 被拖着的那一件改由 DragGhost 画在手指下面，带子上就不再画它。
                if (entry.item === this.dragItem) continue;
                const point = beltPoint(entry.phase);
                if (entry.item.kind === 'ingredient') {
                    const drawn = this.placeSprite(
                        spriteIndex++,
                        artFrame(entry.item.ingredientId),
                        INGREDIENT_BLOCK * k,
                        INGREDIENT_BLOCK * k,
                        point.x,
                        point.y,
                    );
                    if (!drawn) this.drawIngredientBlock(g, point.x, point.y);
                    this.setItemLabel(
                        labelIndex++,
                        point,
                        this.ingredientShortName(entry.item.ingredientId),
                        22,
                        new Color(40, 30, 22, 255),
                        point.y + 30 * k,
                    );
                } else {
                    this.drawBeltContainer(g, point, entry, spriteIndex++, labelIndex++);
                }
            }
        }
        for (let i = labelIndex; i < this.itemLabels.length; i++) this.itemLabels[i].node.active = false;
        for (let i = spriteIndex; i < this.beltSprites.length; i++) this.beltSprites[i].node.active = false;

        this.drawBin(g);
    }

    /**
     * 带面上的分格线（履带节）。
     *
     * 为什么不用「把分格线拆成一张图、整层平移」：带子是个闭合的菱形环，贴图只能
     * 沿直线平移，转过转角就会跑出带面、并在四个角上错开；而要沿环平移就得做
     * UV 滚动，Cocos 的 Sprite 做不到（要自己写 assembler / 材质）。
     *
     * 所以改成**按相位重画**：每格一条线，相位取「两格之间」（+半格），
     * 线的位置来自带子自己的时钟（phaseOf），和物品用的是同一个相位，
     * 因此永远是严格同步的 —— 物品走一格，线也走一格，落地时正好卡在格子中央。
     *
     * 线的两端点在 `layout.seamSegment` 里由美术图的分格线表算出，和传送带贴图
     * 共用 `beltArt` 的同一套 pivot / scale 换算，所以线一定落在带面上，
     * 换分辨率时贴图和线一起等比缩放，不会出现「线比带子偏一截」。
     */
    private drawBeltSeams(g: Graphics, session: LevelSession): void {
        const count = session.belt.slotCount;
        const halfCell = 0.5 / count;
        // 线宽和法线偏移都是「设计像素」，整块世界缩小时要一起缩，
        // 否则窄屏上会看到一条比带子还宽的粗缝。
        const k = worldScaleValue();
        for (let slot = 0; slot < count; slot++) {
            const seg = seamSegment(session.belt.phaseOf(slot) + halfCell);
            if (!seg) continue;

            // 分两段画：深色缝芯 + 一侧的沟沿高光。样式集中在 `beltStyle.ts`，
            // 预览工具读的是同一份数字。
            const style = BELT_SEAM_STYLE;
            const drawLine = (dx: number, width: number, color: readonly [number, number, number, number]) => {
                g.lineWidth = width * k;
                g.strokeColor = new Color(color[0], color[1], color[2], color[3]);
                g.moveTo(seg.inner.x + seg.normal.x * dx * k, seg.inner.y + seg.normal.y * dx * k);
                g.lineTo(seg.outer.x + seg.normal.x * dx * k, seg.outer.y + seg.normal.y * dx * k);
                g.stroke();
            };

            drawLine(0, style.coreWidth, style.coreColor);

            // 沟沿高光必须沿**法线**偏移，不能直接给端点减一个固定的 y ——
            // 那样高光和缝不平行，看上去就是两条错开的线，反而更像「线画歪了」。
            drawLine(style.rimOffset, style.rimWidth, style.rimColor);
        }
    }

    private drawPortMarker(g: Graphics, point: { x: number; y: number }, color: Color): void {
        // 端口标记坐在带面上，尺寸跟着整块世界缩，否则窄屏上会盖住半个走道。
        const k = worldScaleValue();
        g.fillColor = color;
        g.roundRect(point.x - 52 * k, point.y - 15 * k, 104 * k, 30 * k, 12 * k);
        g.fill();
    }

    /**
     * 每张台的「存取区」：带子上挨着它的那一段。
     *
     * 容器和小料只有转进这一段才会被这张台收走，成品点回来也只落回这一段。
     * 把这一段铺一层暖色底，玩家就能看懂「料要在哪一段才被吃」——这是之前最容易误会的地方。
     */
    private drawStationZones(g: Graphics, session: LevelSession): void {
        const activeRoles = session.activeRoles;
        // 等距的走道只有 40 来像素宽，按原型的 82 铺色会溢到玻璃挡板上。
        g.lineWidth = layoutMode() === 'iso' ? 30 * worldScaleValue() : BELT.trackWidth - 8;
        g.strokeColor = new Color(206, 158, 92, 52);
        for (const station of session.stationList) {
            if (!activeRoles.has(station.role)) continue;
            const points = stationZonePoints(station.role);
            const first = points[0];
            if (!first) continue;
            g.moveTo(first.x, first.y);
            for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, points[i].y);
            g.stroke();
        }
    }

    private drawIngredientBlock(g: Graphics, x: number, y: number): void {
        const k = worldScaleValue();
        g.fillColor = new Color(214, 176, 108, 255);
        g.roundRect(x - 34 * k, y - 34 * k, 68 * k, 68 * k, 14 * k);
        g.fill();
        g.lineWidth = 2 * k;
        g.strokeColor = new Color(150, 116, 68, 255);
        g.roundRect(x - 34 * k, y - 34 * k, 68 * k, 68 * k, 14 * k);
        g.stroke();
    }

    /**
     * 带上的容器：`complete` 为真表示这是玩家从台上点回来的成品（碗里填甜品色 + 绿圈）；
     * 否则是刚投出来、正往自己那张台走的空容器，角上标着它要做的那道甜品。
     */
    private drawBeltContainer(
        g: Graphics,
        point: { x: number; y: number },
        entry: ConveyorEntry<BeltItem>,
        spriteIndex: number,
        labelIndex: number,
    ): void {
        const item = entry.item;
        if (item.kind !== 'container') return;
        const done = item.complete;
        const k = worldScaleValue();

        if (done) {
            g.lineWidth = 5 * k;
            g.strokeColor = new Color(150, 216, 160, 255);
            g.circle(point.x, point.y, 54 * k);
            g.stroke();
        }

        const artKey = done ? item.dishId : CONTAINER_ITEMS[item.containerKind];
        const drawn = this.placeSprite(
            spriteIndex,
            artFrame(artKey),
            CONTAINER_SIZE.width * BELT_ITEM_SCALE * k,
            CONTAINER_SIZE.height * BELT_ITEM_SCALE * k,
            point.x,
            point.y,
        );
        if (!drawn) {
            this.drawContainer(g, point.x, point.y, item.containerKind, done ? item.dishId : null, BELT_ITEM_SCALE * k);
        }

        // 成品用亮绿、半成品用浅灰，玩家一眼能分出「这碗可以出餐了」和「这碗还在路上」。
        const labelColor = done ? new Color(150, 216, 160, 255) : new Color(228, 220, 204, 255);
        this.setItemLabel(
            labelIndex,
            point,
            this.ingredientShortNameOfDish(item.dishId),
            20,
            labelColor,
            point.y + 34 * k,
        );
    }

    /** 甜品名取前两字，画在带上的成品旁边。 */
    private ingredientShortNameOfDish(dishId: string): string {
        return this.dishName(dishId).slice(0, 2);
    }

    /** 传送带精灵：有图则显示，返回是否显示了图（否则调用方用代码绘制）。 */
    private placeSprite(index: number, frame: SpriteFrame | null, width: number, height: number, x: number, y: number): boolean {
        if (!this.beltSpriteHost) return false;
        const sprite = spriteAt(this.beltSpriteHost, this.beltSprites, index, 'BeltSprite');
        return showSprite(sprite, frame, width, height, x, y);
    }

    private setItemLabel(
        index: number,
        point: { x: number; y: number },
        text: string,
        fontSize: number,
        color: Color,
        y: number,
    ): void {
        const host = this.beltLabelHost ?? this.node;
        const label = labelAt(host, this.itemLabels, index, 'ItemLabel', fontSize);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.color = color;
        label.node.setPosition(point.x, y, 0);
        label.node.active = true;
    }

    /**
     * 代码绘制的容器：碗是圆底宽口，碟是扁圆盘。
     * 有甜品时在容器里填甜品色，一眼能看出「这碗已经做好了」。
     */
    private drawContainer(
        g: Graphics,
        x: number,
        y: number,
        kind: ContainerKind,
        dishId: string | null,
        scale: number,
    ): void {
        const fill = dishId !== null ? this.dishColor(dishId) : PORCELAIN;
        if (kind === 'plate') {
            g.fillColor = PORCELAIN;
            g.ellipse(x, y - 4 * scale, 52 * scale, 26 * scale);
            g.fill();
            g.fillColor = fill;
            g.ellipse(x, y + 2 * scale, 34 * scale, 15 * scale);
            g.fill();
            return;
        }
        // 碗
        g.fillColor = PORCELAIN;
        g.ellipse(x, y - 8 * scale, 42 * scale, 34 * scale);
        g.fill();
        g.fillColor = fill;
        g.ellipse(x, y + 6 * scale, 40 * scale, 18 * scale);
        g.fill();
        g.lineWidth = 3 * scale;
        g.strokeColor = PORCELAIN_RIM;
        g.ellipse(x, y + 6 * scale, 44 * scale, 20 * scale);
        g.stroke();
    }

    /**
     * 垃圾桶：右下角。点一下丢掉带上一件没用的东西；
     * 拖着东西悬在它上面时高亮，告诉玩家「松手就丢这里」。
     */
    private drawBin(g: Graphics): void {
        const { x, y, size } = BIN;
        const point = this.dragPoint;
        const hot = this.dragItem !== null && point !== null && isBinDropHit(point.x, point.y);
        const pad = hot ? 10 : 0;
        g.fillColor = hot ? new Color(104, 172, 122, 255) : new Color(72, 120, 92, 255);
        g.roundRect(x - size / 2 - pad, y - size / 2 - pad, size + pad * 2, size + pad * 2, 16 + pad);
        g.fill();
        g.lineWidth = hot ? 6 : 3;
        g.strokeColor = hot ? new Color(246, 226, 150, 255) : new Color(150, 210, 168, 255);
        g.roundRect(x - size / 2 - pad, y - size / 2 - pad, size + pad * 2, size + pad * 2, 16 + pad);
        g.stroke();
    }

    /**
     * 被拖着的那一件：跟着手指走。
     *
     * 带子上那一件在拖动期间不画，看起来就是「拿起来了」；松手没落在垃圾桶上就自然回到带上
     * （domain 里它从头到尾都没离开过带子，所以「取消拖动」不需要任何回滚）。
     */
    private drawDragGhost(): void {
        const g = this.dragGraphics;
        if (!g) return;
        g.clear();
        const item = this.dragItem;
        const point = this.dragPoint;
        if (!item || !point) return;

        // 拖的这段时间里它可能被工作台收走了：拖动直接结束，别留一个已经不存在的幽灵。
        const session = this.session;
        if (!session || !session.beltEntries.some((entry) => entry.item === item)) {
            this.dragItem = null;
            this.dragPoint = null;
            return;
        }

        const overBin = isBinDropHit(point.x, point.y);
        const k = worldScaleValue();
        g.fillColor = new Color(0, 0, 0, 60);
        g.circle(point.x, point.y + 6 * k, 54 * k);
        g.fill();

        if (item.kind === 'ingredient') {
            g.fillColor = new Color(214, 176, 108, 240);
            g.roundRect(point.x - 34 * k, point.y - 34 * k, 68 * k, 68 * k, 14 * k);
            g.fill();
        } else {
            this.drawContainer(
                g,
                point.x,
                point.y,
                item.containerKind,
                item.complete ? item.dishId : null,
                BELT_ITEM_SCALE * k,
            );
        }

        g.lineWidth = (overBin ? 5 : 3) * k;
        g.strokeColor = overBin ? new Color(246, 210, 128, 255) : new Color(255, 250, 240, 200);
        g.circle(point.x, point.y, 52 * k);
        g.stroke();
    }

    /** 底部台面：两只容器 + 当前页的小料，每帧按当前关卡重算（不缓存，避免关卡切换后残留）。 */
    private drawPantry(): void {
        const scene = this.mainScene;
        const pages = scene ? scene.pantryPages : [];
        const tabs: PantryTab[] = pages.map((page) => ({
            id: page.id,
            category: page.category,
            name: ui(page.nameKey),
            count: page.items.filter((item) => item.usable).length,
            total: page.items.length,
            page: page.page,
            pages: page.pages,
        }));

        const active = this.activePantryIndex(tabs);
        this.pantryTabIndex = active;
        const slots: PantrySlot[] = (pages[active]?.items ?? []).map((item) => ({
            id: item.id,
            name: this.ingredientName(item.id),
            process: item.usable ? this.ingredientProcess(item.id) : ui('ui.pantry.locked'),
            usable: item.usable,
        }));

        const usable: Record<ContainerKind, boolean> = {
            bowl: scene ? scene.containerUsable.bowl : false,
            plate: scene ? scene.containerUsable.plate : false,
        };
        this.pantryBar?.render(tabs, active, slots, usable);
        this.pantryBar?.renderPowerUps();
        this.pantryBar?.renderPauseButton();
    }

    /**
     * 当前页签下标：记住玩家选的那一页，只在下标越界（切关后页数变少）时回到第 0 页。
     * 判定逻辑在 pantryPages.resolvePantryIndex（纯函数，有单测）。
     */
    private activePantryIndex(tabs: readonly PantryTab[]): number {
        return resolvePantryIndex(tabs, this.pantryTabIndex);
    }

    /** 当前页签里的槽位（命中判定用，与绘制同源）。 */
    private pantrySlots(): { id: string; usable: boolean }[] {
        const pages = this.mainScene?.pantryPages ?? [];
        return pages[this.pantryTabIndex]?.items ?? [];
    }

    /** 原料的工序说明：先切配 / 要烹多久 / 直接可用。工序归属由甜品决定，这里只报时间。 */
    private ingredientProcess(ingredientId: string): string {
        const def = this.ingredientDef(ingredientId);
        if (!def) return '';
        if (def.prepStep === 'chop') return ui('ui.world.prep', { seconds: def.prepSeconds });
        if (def.requiresCooking) return ui('ui.world.cook', { seconds: def.cookSeconds });
        return ui('ui.world.direct_use');
    }

    /**
     * 顶部提示：优先提示「有成品等着点回带子」「有焦掉的要清」，
     * 其次才是「正在做什么」，最后是玩法引导。
     */
    private drawHint(): void {
        const label = this.hintLabel;
        if (!label) return;
        const session = this.session;

        if (session) {
            for (const station of session.stationList) {
                for (const slot of station.slots) {
                    if (!slot || slot.state !== 'ready') continue;
                    label.string = ui('ui.world.hint_ready', { dish: this.dishName(slot.dishId) });
                    label.color = new Color(250, 214, 130, 255);
                    return;
                }
            }
            for (const station of session.stationList) {
                for (const slot of station.slots) {
                    if (!slot || slot.state !== 'burnt') continue;
                    label.string = ui('ui.world.hint_burnt');
                    label.color = new Color(232, 132, 116, 255);
                    return;
                }
            }
            for (const station of session.stationList) {
                for (const slot of station.slots) {
                    if (!slot || slot.state !== 'cooking') continue;
                    const expected = slot.build.expectedIngredientId;
                    // 一碗料都还没下锅时，进度条本来就停在 0（空容器在台上等多久都行），
                    // 这里要明确说「在等哪一味」，否则玩家会以为进度条卡住了。
                    const waitingFirst = slot.build.placedIngredientIds.length === 0;
                    label.string = waitingFirst
                        ? ui('ui.world.hint_waiting_first', {
                              dish: this.dishName(slot.dishId),
                              ingredient: expected ? this.ingredientName(expected) : '',
                          })
                        : ui('ui.world.toast_working', {
                              dish: this.dishName(slot.dishId),
                              ingredient: expected ? this.ingredientName(expected) : '',
                          });
                    label.color = new Color(240, 206, 140, 255);
                    return;
                }
            }
        }
        label.string = ui('ui.world.hint_idle');
        label.color = new Color(168, 156, 144, 255);
    }

    // ---------------------------------------------------------------- 飘字与提示

    private consumeMissedOrders(): void {
        const scene = this.mainScene;
        if (!scene) return;

        const missed = scene.drainMissedOrders();
        if (missed.length === 0) return;

        for (const miss of missed) {
            this.spawnFloat(0, CARD.y, ui('ui.world.float_miss', { dish: this.dishName(miss.dishId) }), new Color(238, 96, 96, 255));
        }
        this.sfx?.play('miss');
        this.flashTimer = DANGER_FLASH_SECONDS;
        scene.flashMoney();
    }

    private drawDangerFlash(dt: number): void {
        const g = this.flashGraphics;
        if (!g) return;
        g.clear();
        if (this.flashTimer <= 0) return;

        this.flashTimer = Math.max(0, this.flashTimer - dt);
        if (this.resultOverlay?.isVisible) return;

        const strength = this.flashTimer / DANGER_FLASH_SECONDS;
        g.lineWidth = 8 + 16 * strength;
        g.strokeColor = new Color(226, 72, 72, Math.round(210 * strength));
        g.rect(-530, -950, 1060, 1900);
        g.stroke();
    }

    private spawnFloat(x: number, y: number, text: string, color: Color): void {
        let index = this.floatTimers.findIndex((timer) => timer <= 0);
        if (index < 0) index = this.floatTimers.length < MAX_FLOATS ? this.floatTimers.length : 0;

        const label = labelAt(this.node, this.floatLabels, index, 'FloatLabel', 42);
        label.string = text;
        label.fontSize = 42;
        label.lineHeight = 48;
        label.color = color;
        label.node.setPosition(x, y, 0);
        label.node.active = true;

        this.floatOrigins[index] = new Vec3(x, y, 0);
        this.floatTimers[index] = FLOAT_SECONDS;
    }

    private updateFloats(dt: number): void {
        for (let i = 0; i < this.floatTimers.length; i++) {
            if (this.floatTimers[i] <= 0) continue;
            this.floatTimers[i] -= dt;
            const remaining = Math.max(0, this.floatTimers[i]);
            const progress = 1 - remaining / FLOAT_SECONDS;
            const origin = this.floatOrigins[i];
            const label = this.floatLabels[i];
            label.node.setPosition(origin.x, origin.y + progress * 96, 0);
            label.node.active = remaining > 0;
        }
    }

    private updateToast(dt: number): void {
        if (this.toastTimer <= 0) return;
        this.toastTimer -= dt;
        if (this.toastTimer <= 0 && this.toastLabel) this.toastLabel.node.active = false;
    }

    // ---------------------------------------------------------------- 工具

    private createGraphicsNode(name: string): Graphics {
        const node = createUiNode(this.node, name);
        return node.addComponent(Graphics);
    }

    private makeLabel(name: string, x: number, y: number, fontSize: number): Label {
        return createLabel(this.node, name, x, y, fontSize);
    }

    private ingredientDef(ingredientId: string) {
        return this.mainScene?.configIngredient(ingredientId) ?? null;
    }

    private ingredientName(ingredientId: string): string {
        const def = this.ingredientDef(ingredientId);
        return def ? ui(def.nameKey) : ingredientId;
    }

    /** 原料块上只用前两个字，放得下。 */
    private ingredientShortName(ingredientId: string): string {
        return this.ingredientName(ingredientId).slice(0, 2);
    }

    private dishName(dishId: string): string {
        const def = this.mainScene?.configDish(dishId) ?? null;
        return def ? ui(def.nameKey) : dishId;
    }

    /**
     * 出餐卡要显示的组合：容器 + 按配方顺序的每一味小料。
     * 每一味都带上「料槽里备好了没有」，卡片上据此把小料块点亮成绿色。
     */
    private dishCardInfo(dishId: string): DishCardInfo | null {
        const dish = this.mainScene?.configDish(dishId) ?? null;
        if (!dish) return null;
        const placed = this.session?.placedCountOf(dishId) ?? 0;
        return {
            name: this.dishName(dishId),
            container: dish.container,
            containerName: ui(dish.container === 'bowl' ? 'ui.world.container_bowl' : 'ui.world.container_plate'),
            steps: dish.sequence.map((stepId, index) => ({
                id: stepId,
                name: this.ingredientName(stepId),
                // 已经下锅的那几味也算「备好了」，卡片上一起点亮。
                ready: index < placed || this.stepStocked(stepId),
            })),
        };
    }

    /** 这一味是不是已经有工作台备好了（料槽里存在能填上它的料）。 */
    private stepStocked(stepId: string): boolean {
        const session = this.session;
        if (!session) return false;
        for (const station of session.stationList) {
            for (const stockId of station.stockIds) {
                if (session.fills(stepId, stockId)) return true;
            }
        }
        return false;
    }

    private dishColor(dishId: string): Color {
        const index = this.mainScene?.dishIndex(dishId) ?? -1;
        return DISH_COLORS[(index < 0 ? 0 : index) % DISH_COLORS.length];
    }

    private dishPatience(dishId: string): number {
        return this.mainScene?.configDish(dishId)?.patienceSeconds ?? 0;
    }
}

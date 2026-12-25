import type { JSX } from 'preact';
import { Button } from '@ui-kit/Button';
import { Dialog } from '@ui-kit/Dialog';

export interface DesignNotesDialogProps {
  open: boolean;
  onClose: () => void;
}

const SKELETON_ITEMS: readonly { title: string; body: string }[] = [
  {
    title: '① 令牌唯一源',
    body: '颜色 / 圆角 / 间距 / 阴影 / 排版 / 动效 / 层级全部落在 tokens.css，组件只消费 var(--mui-*)。',
  },
  {
    title: '② 双主题子树',
    body: '浅色块 :root, [data-theme="light"]；深色块 [data-theme="dark"]。html[data-theme] 切全局，任意子树可强制主题。',
  },
  {
    title: '③ 页面底与表面分层',
    body: '页面底 page（温灰 / 纯黑）+ 卡片 surface（浅色纯白 / 深色深灰）；暗色靠 1px border-subtle 分界，阴影只给浮层。',
  },
  {
    title: '④ 圆角刻度',
    body: '8 / 12 / 16 / 24 / 28 / 32 / 999 七档；嵌套递减：外 16、内 12、内嵌元素 8。',
  },
  {
    title: '⑤ 状态叠加层',
    body: '可交互控件统一 ::after inset:0 overlay：hover / press / focus 换 --mui-color-overlay-*。',
  },
  {
    title: '⑥ 浮层生命周期',
    body: 'Portal → usePresence 进出动画 → pushModal 锁滚动 + inert → useFocusTrap 焦点陷阱与归还 → useDismiss ESC 栈。',
  },
  {
    title: '⑦ 动效 token 化',
    body: '时长与缓动全部引用 --mui-dur-* / --mui-ease-*；reduced-motion 只归零 token 即全站生效。',
  },
];

/** 设计说明 Dialog：7 条可迁移骨架、圆角近似、派生令牌声明、MIUIX 来源快照（纯文本不联网）、复用三步。 */
export function DesignNotesDialog({ open, onClose }: DesignNotesDialogProps): JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="设计说明"
      description="这套 Showcase 是 Bili Pluma 后续首页美化的设计系统验证：MIUIX（HyperOS 4）语言 + 桌面网页适配。"
      testId="dialog-notes"
      actions={
        <>
          <Button variant="text" size="sm" onClick={onClose}>
            关闭
          </Button>
          <Button variant="filled" size="sm" autoFocus onClick={onClose}>
            知道了
          </Button>
        </>
      }
    >
      <div class="mx-notes">
        <ul class="mx-notes__skeleton">
          {SKELETON_ITEMS.map((item) => (
            <li class="mx-notes__item" key={item.title}>
              <span class="mx-notes__item-title">{item.title}</span>
              <span class="mx-notes__item-body">{item.body}</span>
            </li>
          ))}
        </ul>
        <div class="mx-notes__meta">
          <p>
            <strong>派生令牌：</strong>
            primary-text / error-text / success / warning / border-subtle 为对比度达 AA 的派生值，非
            MIUIX 原值。
          </p>
          <p>
            <strong>圆角近似：</strong>
            MIUIX 的连续曲率（squircle）在网页以 border-radius 圆弧近似；支持 corner-shape
            的浏览器做渐进增强。
          </p>
          <p>
            <strong>来源快照：</strong>
            compose-miuix-ui/miuix（commit 3564634）源码与文档实测，离线快照，不发起任何网络请求。
          </p>
          <p>
            <strong>复用三步：</strong>① 打包或复制 showcase/src/design/tokens.css；② 在宿主元素设
            data-theme=&quot;light|dark&quot;；③ 按需复制 controls.css / overlay.css 的 mx- 组件块。
          </p>
        </div>
      </div>
    </Dialog>
  );
}

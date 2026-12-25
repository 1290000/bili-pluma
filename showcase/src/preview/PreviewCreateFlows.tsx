import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Button, IconButton } from '@ui-kit/Button';
import { Dialog } from '@ui-kit/Dialog';
import { TextField } from '@ui-kit/Field';
import { Select } from '@ui-kit/Menu';
import { PREVIEW_CATEGORIES, PREVIEW_STATS, PREVIEW_WORKS } from './mock-data';
import type { PreviewDraft } from './preview-session';

const CATEGORY_OPTIONS = PREVIEW_CATEGORIES.map((channel) => ({
  value: channel.id,
  label: channel.name,
}));

function categoryNameOf(id: string): string {
  return PREVIEW_CATEGORIES.find((channel) => channel.id === id)?.name ?? id;
}

export interface CreateWorksViewProps {
  drafts: readonly PreviewDraft[];
  onUploadOpen(): void;
  onBack(): void;
}

/**
 * 创作中心 · 内容管理（同一 create Popover 内的子视图；glass 360 / role=dialog / aria-label 内容管理（本地模拟））。
 * 头部返回按钮（`data-autofocus`，初始焦点）+ 标题「内容管理」+ 副行「草稿与作品 · 模拟数据」；
 * 草稿区（session.drafts 新→旧，非交互行，空 → 提示行 + 「视频投稿」入口）；已发布区（PREVIEW_WORKS 3 条静态模拟）。
 */
export function CreateWorksView(props: CreateWorksViewProps): JSX.Element {
  const { drafts, onUploadOpen, onBack } = props;
  return (
    <div class="pv-panel">
      <div class="pv-panel__head">
        <div class="pv-panel__heading">
          <h2 class="pv-panel__title">
            <IconButton
              icon="chevron-left"
              label="返回创作菜单"
              size="sm"
              variant="plain"
              autoFocus
              testId="preview-create-back"
              onClick={onBack}
            />
            <span>内容管理</span>
          </h2>
          <p class="pv-panel__sub">草稿与作品 · 模拟数据</p>
        </div>
      </div>
      <div class="pv-panel__body">
        <h3 class="pv-panel__section-title">草稿</h3>
        {drafts.length === 0 ? (
          <div class="pv-panel__hint" data-testid="preview-create-works-empty">
            <span>还没有草稿，去「视频投稿」创建一条</span>
            <Button
              variant="text"
              size="sm"
              testId="preview-create-works-upload"
              onClick={onUploadOpen}
            >
              视频投稿
            </Button>
          </div>
        ) : (
          <ul class="pv-panel__list" aria-label="草稿列表">
            {drafts.map((draft) => (
              <li
                class="pv-panel__row"
                key={draft.id}
                data-testid={`preview-create-works-item-${draft.id}`}
              >
                <div class="pv-panel__main pv-panel__main--static">
                  <span class="pv-panel__text">
                    <span class="pv-panel__row-title">{draft.title}</span>
                    <span class="pv-panel__meta">{categoryNameOf(draft.category)} · 刚刚</span>
                  </span>
                  <span class="pv-chip pv-chip--draft">草稿</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <h3 class="pv-panel__section-title">已发布（模拟）</h3>
        <ul class="pv-panel__list" aria-label="已发布作品（模拟）">
          {PREVIEW_WORKS.map((work) => (
            <li
              class="pv-panel__row"
              key={work.id}
              data-testid={`preview-create-works-item-${work.id}`}
            >
              <div class="pv-panel__main pv-panel__main--static">
                <span class="pv-panel__text">
                  <span class="pv-panel__row-title">{work.title}</span>
                  <span class="pv-panel__meta">
                    播放 {work.plays} · 弹幕 {work.danmaku}（模拟）
                  </span>
                </span>
                <span class="pv-chip pv-chip--published">已发布</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p class="pv-panel__foot">本地演示 · 模拟数据，不连接 Bilibili</p>
    </div>
  );
}

export interface CreateStatsViewProps {
  /** 草稿数（投稿数 = 已发布 3 + 草稿数） */
  draftCount: number;
  onBack(): void;
}

/**
 * 创作中心 · 创作数据（同一 create Popover 内的子视图；glass 360 / role=dialog）。
 * 2×2 指标卡：播放量 / 弹幕 / 粉丝 / 投稿（= PREVIEW_WORKS.length + drafts.length，随保存草稿 +1）；
 * 全部标明「模拟数据」，脚注「近 7 天 · 模拟指标，不来自真实账号」。
 */
export function CreateStatsView(props: CreateStatsViewProps): JSX.Element {
  const { draftCount, onBack } = props;
  const workCount = PREVIEW_WORKS.length + draftCount;
  return (
    <div class="pv-panel">
      <div class="pv-panel__head">
        <div class="pv-panel__heading">
          <h2 class="pv-panel__title">
            <IconButton
              icon="chevron-left"
              label="返回创作菜单"
              size="sm"
              variant="plain"
              autoFocus
              testId="preview-create-back"
              onClick={onBack}
            />
            <span>创作数据</span>
            <span class="pv-panel__badge">模拟数据</span>
          </h2>
          <p class="pv-panel__sub">近 7 天创作概览 · 模拟数据</p>
        </div>
      </div>
      <div class="pv-panel__body">
        <div class="pv-stats__grid">
          <div class="pv-stats__metric">
            <span class="pv-stats__label">播放量</span>
            <span class="pv-stats__value" data-testid="preview-create-stat-plays">
              {PREVIEW_STATS.plays}
            </span>
          </div>
          <div class="pv-stats__metric">
            <span class="pv-stats__label">弹幕</span>
            <span class="pv-stats__value" data-testid="preview-create-stat-danmaku">
              {PREVIEW_STATS.danmaku}
            </span>
          </div>
          <div class="pv-stats__metric">
            <span class="pv-stats__label">粉丝</span>
            <span class="pv-stats__value" data-testid="preview-create-stat-fans">
              {PREVIEW_STATS.fans}
            </span>
          </div>
          <div class="pv-stats__metric">
            <span class="pv-stats__label">投稿</span>
            <span class="pv-stats__value" data-testid="preview-create-stat-works">
              {workCount}
            </span>
          </div>
        </div>
      </div>
      <p class="pv-panel__foot">近 7 天 · 模拟指标，不来自真实账号</p>
    </div>
  );
}

export interface PreviewUploadValues {
  title: string;
  desc: string;
  category: string;
}

export interface PreviewUploadDialogProps {
  open: boolean;
  /** Preview 动效开关（Dialog motion 透传；off → 立即卸载） */
  motion: boolean;
  onClose(): void;
  /** 校验通过：写入 session.drafts（BilibiliPreview handleSaveDraft） */
  onSave(values: PreviewUploadValues): void;
  /** 保存后：关窗 + Toast「已保存为本地模拟草稿」（含「查看」→ 内容管理） */
  onSuccess(): void;
}

interface UploadErrors {
  title: string;
  category: string;
}

const NO_ERRORS: UploadErrors = { title: '', category: '' };

/**
 * 视频投稿（本地演示 Dialog · solid md 520）：
 * 标题（必填 ≥2 字，maxLength 40，autoFocus → data-autofocus）/ 简介（可选 ≤120，多行）/
 * 分区 Select（PREVIEW_CATEGORIES 11 项；`elevated` 下拉 z 902 压过 Dialog layer 901）。
 * 校验失败：aria-invalid + 行内 error（`preview-upload-title` 无独立 error testid；分区 `preview-upload-category-error`）并聚焦首个错误字段；
 * 通过：onSave(values) → onSuccess()；无 file input、无网络请求、无上传措辞。
 */
export function PreviewUploadDialog(props: PreviewUploadDialogProps): JSX.Element {
  const { open, motion, onClose, onSave, onSuccess } = props;
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('');
  const [errors, setErrors] = useState<UploadErrors>(NO_ERRORS);

  // 每次打开都是干净表单（关闭期间的旧值 / 旧错误不残留）
  useEffect(() => {
    if (!open) return;
    setTitle('');
    setDesc('');
    setCategory('');
    setErrors(NO_ERRORS);
  }, [open]);

  const handleTitle = (value: string): void => {
    setTitle(value);
    setErrors((prev) => (prev.title === '' ? prev : { ...prev, title: '' }));
  };

  const handleDesc = (value: string): void => {
    setDesc(value);
  };

  const handleCategory = (value: string): void => {
    setCategory(value);
    setErrors((prev) => (prev.category === '' ? prev : { ...prev, category: '' }));
  };

  const handleSubmit = (): void => {
    const nextTitle = title.trim().length < 2 ? '请输入标题（至少 2 个字）' : '';
    const nextCategory = category === '' ? '请选择分区' : '';
    if (nextTitle !== '' || nextCategory !== '') {
      setErrors({ title: nextTitle, category: nextCategory });
      // 聚焦首个错误字段（标题优先；否则分区触发按钮）
      window.requestAnimationFrame(() => {
        const target =
          nextTitle !== ''
            ? document.querySelector<HTMLElement>('[data-testid="preview-upload-title"]')
            : document.querySelector<HTMLElement>('[data-testid="preview-upload-category"]');
        target?.focus({ preventScroll: true });
      });
      return;
    }
    onSave({ title: title.trim(), desc: desc.trim(), category });
    onSuccess();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="视频投稿（本地演示）"
      description="仅本地演示：不会读取或上传真实视频文件，也不会提交到 B 站。"
      width="md"
      testId="preview-upload-dialog"
      class="pv-upload"
      motion={motion}
      actions={
        <>
          <Button variant="outlined" testId="preview-upload-cancel" onClick={onClose}>
            取消
          </Button>
          <Button variant="tonal" testId="preview-upload-submit" onClick={handleSubmit}>
            保存草稿（演示）
          </Button>
        </>
      }
    >
      <TextField
        label="标题"
        value={title}
        onChange={handleTitle}
        maxLength={40}
        testId="preview-upload-title"
        error={errors.title === '' ? undefined : errors.title}
        helper={errors.title === '' ? '2–40 字' : undefined}
        autoFocus
      />
      <TextField
        label="简介（可选）"
        multiline
        rows={3}
        value={desc}
        onChange={handleDesc}
        maxLength={120}
        testId="preview-upload-desc"
      />
      <Select
        label="分区"
        value={category}
        options={CATEGORY_OPTIONS}
        onChange={handleCategory}
        testId="preview-upload-category"
        error={errors.category === '' ? undefined : errors.category}
        elevated
      />
    </Dialog>
  );
}

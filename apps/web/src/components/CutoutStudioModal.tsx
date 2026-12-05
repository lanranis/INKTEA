import { useRef, useState } from 'react';
import type { CutoutMethod, CutoutPosition, SubjectBbox } from '@mydaily/shared';
import {
  Check,
  Crosshair,
  Loader2,
  MousePointerClick,
  Move,
  RotateCcw,
  Sparkles,
  SquareDashed,
  X
} from 'lucide-react';
import {
  runAutoSubjectCutout,
  runPromptCutout,
  type CutoutEngineMode,
  type CutoutProgress,
  type PromptBox,
  type PromptPoint
} from '../lib/ai-cutout';
import { computeCenteredTransform, type RenderedStickerAssets } from '../lib/sticker-renderer';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export interface CutoutStudioResult {
  cutoutDataUrl: string;
  stickerDataUrl: string;
  subjectBbox: SubjectBbox;
  cutoutPosition: CutoutPosition;
  cutoutMethod: CutoutMethod;
  width: number;
  height: number;
}

interface CutoutStudioModalProps {
  originalDataUrl: string;
  initialPosition?: CutoutPosition;
  onCancel: () => void;
  onConfirm: (result: CutoutStudioResult) => void;
}

export function CutoutStudioModal({
  originalDataUrl,
  initialPosition = 'original_position',
  onCancel,
  onConfirm
}: CutoutStudioModalProps) {
  useBodyScrollLock(true);
  const [tab, setTab] = useState<'auto' | 'prompt'>('auto');
  const [engine, setEngine] = useState<CutoutEngineMode>('onnx_ai');
  const [promptTool, setPromptTool] = useState<'include' | 'exclude' | 'box'>('include');
  const [points, setPoints] = useState<PromptPoint[]>([]);
  const [box, setBox] = useState<PromptBox | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);

  const [cutoutPosition, setCutoutPosition] = useState<CutoutPosition>(initialPosition);
  const [previewOriginal, setPreviewOriginal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<CutoutProgress | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<RenderedStickerAssets | null>(null);
  const [usedMethod, setUsedMethod] = useState<CutoutMethod>('auto_subject');

  const stageRef = useRef<HTMLDivElement | null>(null);

  const getNormalizedCoords = (e: React.MouseEvent): { x: number; y: number } | null => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    };
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (tab !== 'prompt' || loading) return;
    const pt = getNormalizedCoords(e);
    if (!pt) return;
    if (promptTool === 'box') {
      setDragStart(pt);
      setBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      return;
    }
    const label: 1 | 0 = e.shiftKey || promptTool === 'exclude' ? 0 : 1;
    setPoints((prev) => [...prev, { x: pt.x, y: pt.y, label }]);
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (!dragStart || promptTool !== 'box') return;
    const pt = getNormalizedCoords(e);
    if (!pt) return;
    setBox({ x1: dragStart.x, y1: dragStart.y, x2: pt.x, y2: pt.y });
  };

  const handleStageMouseUp = () => {
    if (dragStart) setDragStart(null);
  };

  const handleRunAuto = async () => {
    setLoading(true);
    setNote(null);
    setProgress({ stage: '准备运行免费主体抠图...', percent: 10 });
    try {
      const out = await runAutoSubjectCutout(originalDataUrl, engine, setProgress);
      setResult(out.assets);
      setUsedMethod('auto_subject');
      setPreviewOriginal(false);
      if (out.fallbackNote) setNote(out.fallbackNote);
    } catch (err) {
      setNote(err instanceof Error ? err.message : '抠图处理失败');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const handleRunPrompt = async () => {
    if (points.length === 0 && !box) {
      setNote('请先在左侧原图上点击或框选想要抠出的物体');
      return;
    }
    setLoading(true);
    setNote(null);
    setProgress({ stage: '正在分割你选中的物体...', percent: 15 });
    try {
      const out = await runPromptCutout(originalDataUrl, points, box, engine, setProgress);
      setResult(out.assets);
      setUsedMethod('user_prompt');
      setPreviewOriginal(false);
      if (out.fallbackNote) setNote(out.fallbackNote);
    } catch (err) {
      setNote(err instanceof Error ? err.message : '选区抠图失败');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overscroll-none">
      <div className="w-full max-w-[880px] rounded-2xl bg-white border border-[#EAEAEA] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#F0F0F0] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[#141413]">免费本地 AI 抠图工作台</h3>
            <p className="text-[11px] text-[#8E8E93]">
              零服务器费用 · 自动抠主体（RMBG）或点选/框选指定物体（SlimSAM）
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Engine Switcher */}
            <div className="inline-flex rounded-lg bg-[#F5F5F4] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setEngine('onnx_ai')}
                className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                  engine === 'onnx_ai' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#737373]'
                }`}
              >
                本地免费 AI (ONNX)
              </button>
              <button
                type="button"
                onClick={() => setEngine('fast_local')}
                className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                  engine === 'fast_local' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#737373]'
                }`}
              >
                极速零下载
              </button>
            </div>

            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-full text-[#8E8E93] hover:text-[#141413] hover:bg-[#F5F5F4] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs & Tools */}
        <div className="px-5 py-2.5 bg-[#FCFCFB] border-b border-[#F0F0F0] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('auto')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                tab === 'auto'
                  ? 'bg-[#141413] text-white'
                  : 'bg-white border border-[#E6E6E6] text-[#525252] hover:text-[#141413]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI 自动抠主体</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('prompt')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                tab === 'prompt'
                  ? 'bg-[#141413] text-white'
                  : 'bg-white border border-[#E6E6E6] text-[#525252] hover:text-[#141413]'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>点选 / 框选指定内容</span>
            </button>
          </div>

          {tab === 'prompt' && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPromptTool('include')}
                className={`px-2 py-1 rounded-md border cursor-pointer ${
                  promptTool === 'include'
                    ? 'bg-[#ECFDF5] border-[#34D399] text-[#065F46] font-medium'
                    : 'bg-white border-[#E5E5E5] text-[#666]'
                }`}
              >
                + 点选保留
              </button>
              <button
                type="button"
                onClick={() => setPromptTool('exclude')}
                className={`px-2 py-1 rounded-md border cursor-pointer ${
                  promptTool === 'exclude'
                    ? 'bg-[#FEF2F2] border-[#F87171] text-[#991B1B] font-medium'
                    : 'bg-white border-[#E5E5E5] text-[#666]'
                }`}
              >
                - 点选排除
              </button>
              <button
                type="button"
                onClick={() => setPromptTool('box')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer ${
                  promptTool === 'box'
                    ? 'bg-[#EFF6FF] border-[#60A5FA] text-[#1E40AF] font-medium'
                    : 'bg-white border-[#E5E5E5] text-[#666]'
                }`}
              >
                <SquareDashed className="w-3 h-3" />
                <span>画框选中</span>
              </button>
              {(points.length > 0 || box) && (
                <button
                  type="button"
                  onClick={() => {
                    setPoints([]);
                    setBox(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#8E8E93] hover:text-[#141413] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>清空标记</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dual Pane Canvas: Left = Source + Interactive Prompting, Right = Pure White Sticker Preview */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 overflow-y-auto overscroll-contain">
          {/* Left: Source Photo */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#666]">
              <span className="font-medium text-[#141413]">
                {tab === 'prompt' ? '在原图上点击或框选想抠出的物体' : '原始图片'}
              </span>
              {tab === 'prompt' && (
                <span className="text-[11px] text-[#8E8E93]">
                  已标记 {points.length} 点{box ? ' + 1 框' : ''}
                </span>
              )}
            </div>

            <div
              ref={stageRef}
              onMouseDown={handleStageMouseDown}
              onMouseMove={handleStageMouseMove}
              onMouseUp={handleStageMouseUp}
              onMouseLeave={handleStageMouseUp}
              className={`relative w-full aspect-[4/3] rounded-xl overflow-hidden border border-[#EAEAEA] bg-[#FAFAFA] select-none ${
                tab === 'prompt' ? 'cursor-crosshair' : ''
              }`}
            >
              <img
                src={originalDataUrl}
                alt="待抠原图"
                draggable={false}
                className="w-full h-full object-contain pointer-events-none"
              />

              {/* Rendered Prompt Box */}
              {tab === 'prompt' && box && (
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-[#3B82F6] bg-[#3B82F6]/10 rounded-sm"
                  style={{
                    left: `${Math.min(box.x1, box.x2) * 100}%`,
                    top: `${Math.min(box.y1, box.y2) * 100}%`,
                    width: `${Math.abs(box.x2 - box.x1) * 100}%`,
                    height: `${Math.abs(box.y2 - box.y1) * 100}%`
                  }}
                />
              )}

              {/* Rendered Prompt Points */}
              {tab === 'prompt' &&
                points.map((pt, idx) => (
                  <span
                    key={idx}
                    className={`pointer-events-none absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-md ${
                      pt.label === 1 ? 'bg-[#10B981]' : 'bg-[#EF4444]'
                    }`}
                    style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                  />
                ))}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={tab === 'auto' ? handleRunAuto : handleRunPrompt}
              className="w-full py-2.5 rounded-xl bg-[#141413] text-white text-xs font-medium hover:bg-[#2B2927] disabled:opacity-60 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {progress?.stage || '处理中...'}
                    {typeof progress?.percent === 'number' ? ` ${progress.percent}%` : ''}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{tab === 'auto' ? '一键生成白边主体抠图' : '按标记抠出指定物体'}</span>
                </>
              )}
            </button>
          </div>

          {/* Right: Pure White Threads Preview (Zero gray background box!) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#141413]">纯白画布实效预览（无底框）</span>
              <div className="inline-flex rounded-lg bg-[#F5F5F4] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCutoutPosition('original_position')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md cursor-pointer transition ${
                    cutoutPosition === 'original_position'
                      ? 'bg-white text-[#141413] shadow-xs font-medium'
                      : 'text-[#737373]'
                  }`}
                >
                  <Crosshair className="w-3 h-3" />
                  <span>保留原图位置</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCutoutPosition('centered')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md cursor-pointer transition ${
                    cutoutPosition === 'centered'
                      ? 'bg-white text-[#141413] shadow-xs font-medium'
                      : 'text-[#737373]'
                  }`}
                >
                  <Move className="w-3 h-3" />
                  <span>默认居中</span>
                </button>
              </div>
            </div>

            <div
              onClick={() => result && setPreviewOriginal((v) => !v)}
              className={`relative w-full aspect-[4/3] rounded-xl border border-dashed border-[#EFEFEF] bg-white flex items-center justify-center overflow-hidden ${
                result ? 'cursor-pointer' : ''
              }`}
              title={result ? '点击切换原图 / 白边抠图对比' : undefined}
            >
              {result ? (
                <>
                  <img
                    src={originalDataUrl}
                    alt="原图对比"
                    className="absolute inset-0 w-full h-full object-contain transition-opacity duration-300"
                    style={{ opacity: previewOriginal ? 1 : 0 }}
                  />
                  <img
                    src={result.stickerDataUrl}
                    alt="白边贴纸效果"
                    className="media-cutout-img absolute inset-0 w-full h-full object-contain"
                    style={{
                      opacity: previewOriginal ? 0 : 1,
                      transform:
                        !previewOriginal && cutoutPosition === 'centered'
                          ? computeCenteredTransform(result.subjectBbox)
                          : 'none'
                    }}
                  />
                  <span className="absolute bottom-2 right-2 text-[10px] px-2 py-0.5 rounded-full bg-[#141413]/70 text-white">
                    {previewOriginal ? '原图 · 点击回贴纸' : '白边抠图 · 点击看原图'}
                  </span>
                </>
              ) : (
                <div className="text-center px-6 text-xs text-[#9A9A9A] space-y-1">
                  <Sparkles className="w-5 h-5 mx-auto opacity-45" />
                  <p>点击左侧按钮生成无底框白边抠图</p>
                  <p className="text-[11px] opacity-80">将自动记录原图空间坐标，发后也可随时切原图或居中</p>
                </div>
              )}
            </div>

            {note && (
              <div className="text-[11px] px-3 py-2 rounded-lg bg-[#F5F5F5] border border-[#E5E5E5] text-[#555555]">
                {note}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#F0F0F0] flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-1.5 rounded-xl text-xs font-medium text-[#666] hover:bg-[#F5F5F4] cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() => {
              if (!result) return;
              onConfirm({
                cutoutDataUrl: result.cutoutDataUrl,
                stickerDataUrl: result.stickerDataUrl,
                subjectBbox: result.subjectBbox,
                cutoutPosition,
                cutoutMethod: usedMethod,
                width: result.width,
                height: result.height
              });
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-medium bg-black text-white hover:bg-[#262626] disabled:opacity-40 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>应用此白边抠图</span>
          </button>
        </div>
      </div>
    </div>
  );
}

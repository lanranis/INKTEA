import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Globe, Loader2, LocateFixed, MapPin, PenLine, X } from 'lucide-react';
import type { LocationKind } from '../lib/composer-draft';
import {
  reverseEarthLocation,
  searchEarthLocations,
  type EarthPlace
} from '../lib/earth-locations';
import { useSmartPopover } from '../lib/use-smart-popover';
import { EmptyState } from './EmptyStateIllustration';
import { IconTooltip } from './IconTooltip';

interface LocationPopoverProps {
  locationName: string;
  locationKind?: LocationKind;
  recentLocations: string[];
  onChangeLocation: (value: string, kind: LocationKind) => void;
  align?: 'left' | 'right';
}

const PLAIN_DESCRIPTIONS = ['自己家', '家中书桌', '窗边', '通勤路上', '楼下咖啡馆', '公园长椅'];

export function LocationPopover({
  locationName,
  locationKind = 'earth',
  recentLocations,
  onChangeLocation,
  align = 'left'
}: LocationPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<LocationKind>(locationKind);
  const [draft, setDraft] = useState(locationName);
  const [earthResults, setEarthResults] = useState<EarthPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverStyle = useSmartPopover({
    open,
    triggerRef: rootRef,
    popoverRef,
    preferredAlign: align,
    preferredPlacement: 'bottom'
  });

  useEffect(() => {
    setDraft(locationName);
  }, [locationName]);

  useEffect(() => {
    if (open) {
      setMode(locationName ? locationKind : mode);
    }
  }, [open, locationName, locationKind]);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Debounced real Earth address search (only in 'earth' mode)
  useEffect(() => {
    if (!open || mode !== 'earth') {
      setSearching(false);
      return;
    }
    const q = draft.trim();
    if (!q) {
      setEarthResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchEarthLocations(q)
        .then((items) => {
          if (!cancelled) {
            setEarthResults(items);
          }
        })
        .catch(() => {
          if (!cancelled) setEarthResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [draft, open, mode]);

  const recentList = useMemo(() => {
    const plainSet = new Set(PLAIN_DESCRIPTIONS);
    const merged = recentLocations.map((s) => s.trim()).filter((s) => s && !plainSet.has(s));
    return [...new Set(merged)].slice(0, 5);
  }, [recentLocations]);

  const pickLocation = (val: string, kind: LocationKind) => {
    const clean = val.trim().slice(0, 40);
    onChangeLocation(clean, kind);
    setDraft(clean);
    setLocateError(null);
    setOpen(false);
  };

  const handleLocateCurrent = () => {
    if (locating) return;
    if (!navigator.geolocation) {
      setLocateError('当前浏览器不支持定位，可手动搜索或切换至白描');
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void reverseEarthLocation(pos.coords.latitude, pos.coords.longitude)
          .then((item) => {
            if (item?.label) {
              pickLocation(item.label, 'earth');
            } else {
              setLocateError('未能解析当前位置，请手动搜索或切换至白描');
            }
          })
          .catch(() => {
            setLocateError('暂时无法获取真实地址，可切换至白描填写');
          })
          .finally(() => {
            setLocating(false);
          });
      },
      () => {
        setLocating(false);
        setLocateError('未授予浏览器定位权限，可搜索真实地址或切换至白描');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const trimmedDraft = draft.trim();

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <IconTooltip
        label={
          locationName
            ? `${locationKind === 'plain' ? '白描' : '地址'}：${locationName}`
            : '添加位置'
        }
        align={align}
      >
        <button
          type="button"
          onClick={() => {
            setLocateError(null);
            setOpen((v) => !v);
          }}
          aria-label="添加位置"
          className={`h-7 px-2 rounded-lg inline-flex items-center gap-1 text-xs transition cursor-pointer ${
            locationName
              ? locationKind === 'plain'
                ? 'text-[#1D6A42] hover:bg-[#F5F5F5]'
                : 'text-[#101010] hover:bg-[#F5F5F5]'
              : open
                ? 'bg-[#F5F5F5] text-black'
                : 'text-[#888888] hover:bg-[#F5F5F5] hover:text-black'
          }`}
        >
          <MapPin
            className={`w-3.5 h-3.5 ${
              locationName ? 'fill-current [&>circle]:fill-white [&>circle]:stroke-none' : ''
            }`}
          />
        </button>
      </IconTooltip>

      {open && (
        <div
          ref={popoverRef}
          style={popoverStyle}
          className="w-[min(calc(100vw-24px),288px)] rounded-2xl bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] p-2.5 space-y-2.5"
        >
          {/* Segmented Mode Switch: 地址 vs 白描 */}
          <div className="grid grid-cols-2 rounded-xl bg-[#F3F3F4] p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => {
                setMode('earth');
                setLocateError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[10px] font-medium transition cursor-pointer ${
                mode === 'earth'
                  ? 'bg-white text-[#101010] shadow-2xs'
                  : 'text-[#777777] hover:text-black'
              }`}
            >
              <Globe className="w-3 h-3" />
              <span>地址</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('plain');
                setLocateError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[10px] font-medium transition cursor-pointer ${
                mode === 'plain'
                  ? 'bg-white text-[#1D5A3B] shadow-2xs'
                  : 'text-[#777777] hover:text-black'
              }`}
            >
              <PenLine className="w-3 h-3" />
              <span>白描</span>
            </button>
          </div>

          {/* Mode 1: 地址 */}
          {mode === 'earth' ? (
            <>
              <div className="flex items-center gap-1.5 bg-[#F5F5F5] focus-within:bg-[#EFEFEF] rounded-xl px-2.5 py-1.5 transition">
                <MapPin className="w-3.5 h-3.5 text-[#555555] shrink-0" />
                <input
                  type="text"
                  maxLength={40}
                  autoFocus
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setLocateError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && earthResults[0]) {
                      e.preventDefault();
                      pickLocation(earthResults[0].label, 'earth');
                    }
                  }}
                  placeholder="搜索城市、街道或地标…"
                  className="flex-1 min-w-0 text-xs bg-transparent text-[#101010] placeholder:text-[#999999] focus:outline-none"
                />
                {trimmedDraft && (
                  <button
                    type="button"
                    aria-label="清空输入"
                    onClick={() => setDraft('')}
                    className="p-0.5 text-[#999999] hover:text-black cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={locating}
                  onClick={handleLocateCurrent}
                  title="定位当前地址"
                  aria-label="定位当前地址"
                  className="p-1 rounded-lg bg-white text-[#555555] hover:text-black shadow-2xs cursor-pointer shrink-0 disabled:opacity-50 transition"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LocateFixed className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {locateError && (
                <p className="text-[11px] text-[#888888] px-1 leading-snug">{locateError}</p>
              )}

              {trimmedDraft ? (
                <div className="space-y-1 max-h-[210px] overflow-y-auto overscroll-contain">
                  {searching && (
                    <div className="flex items-center gap-1.5 px-2 py-2 text-[11px] text-[#888888]">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>搜索地址中…</span>
                    </div>
                  )}
                  {!searching && earthResults.length === 0 ? (
                    <EmptyState
                      size="sm"
                      scene="map-empty"
                      title="地图上暂时没找到这里"
                      description="也许是个只有你懂的秘密角落"
                      className="!py-2.5"
                      action={
                        <button
                          type="button"
                          onClick={() => setMode('plain')}
                          className="px-2.5 py-1 rounded-full bg-[#EFF6F2] text-[#1D5A3B] hover:bg-[#E3EFE8] text-[11px] font-medium cursor-pointer transition"
                        >
                          切换为「白描」写下它
                        </button>
                      }
                    />
                  ) : (
                    earthResults.map((place) => {
                      const active = locationKind === 'earth' && locationName === place.label;
                      return (
                        <button
                          key={place.id}
                          type="button"
                          onClick={() => pickLocation(place.label, 'earth')}
                          className={`w-full text-left px-2 py-1.5 rounded-xl flex items-start justify-between gap-2 cursor-pointer transition ${
                            active ? 'bg-[#F0F0F0]' : 'hover:bg-[#F6F6F6]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-[#101010] font-medium truncate">
                              {place.label}
                            </div>
                            {place.subtitle && (
                              <div className="text-[10.5px] text-[#888888] truncate mt-0.5">
                                {place.subtitle}
                              </div>
                            )}
                          </div>
                          {active && <Check className="w-3.5 h-3.5 text-black shrink-0 mt-0.5" />}
                        </button>
                      );
                    })
                  )}
                </div>
              ) : (
                recentList.length > 0 && (
                  <div className="space-y-0.5 max-h-[168px] overflow-y-auto overscroll-contain">
                    {recentList.map((loc) => {
                      const active = locationKind === 'earth' && locationName === loc;
                      return (
                        <button
                          key={loc}
                          type="button"
                          onClick={() => pickLocation(active ? '' : loc, 'earth')}
                          className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                            active
                              ? 'bg-[#F0F0F0] text-black font-medium'
                              : 'text-[#555555] hover:bg-[#F6F6F6]'
                          }`}
                        >
                          <span className="truncate">{loc}</span>
                          {active && <Check className="w-3 h-3 text-black shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )
              )}
            </>
          ) : (
            /* Mode 2: 白描 */
            <>
              <div className="flex items-center gap-1.5 bg-[#F5F5F5] focus-within:bg-[#EFEFEF] rounded-xl px-2.5 py-1.5 transition">
                <PenLine className="w-3.5 h-3.5 text-[#2A8254] shrink-0" />
                <input
                  type="text"
                  maxLength={40}
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && trimmedDraft) {
                      e.preventDefault();
                      pickLocation(trimmedDraft, 'plain');
                    }
                  }}
                  placeholder="如「自己家」「窗边」…"
                  className="flex-1 min-w-0 text-xs bg-transparent text-[#101010] placeholder:text-[#999999] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!trimmedDraft}
                  onClick={() => pickLocation(trimmedDraft, 'plain')}
                  className="text-[11px] px-2 py-0.5 rounded-lg bg-white text-black shadow-2xs hover:bg-[#FAFAFA] cursor-pointer shrink-0 disabled:opacity-40"
                >
                  确定
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PLAIN_DESCRIPTIONS.map((spot) => {
                  const active = locationKind === 'plain' && locationName === spot;
                  return (
                    <button
                      key={spot}
                      type="button"
                      onClick={() => pickLocation(active ? '' : spot, 'plain')}
                      className={`px-2.5 py-1 rounded-full text-[11.5px] transition cursor-pointer ${
                        active
                          ? 'bg-[#1D6A42] text-white'
                          : 'bg-[#EFF6F2] text-[#1D5A3B] border border-dashed border-[#B5D6C3] hover:bg-[#E3EFE8]'
                      }`}
                    >
                      {spot}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {locationName && (
            <button
              type="button"
              onClick={() => pickLocation('', mode)}
              className="w-full flex items-center justify-center gap-1 pt-1.5 border-t border-[#F0F0F0] text-[11px] text-[#999999] hover:text-[#DC2626] cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>清除位置</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

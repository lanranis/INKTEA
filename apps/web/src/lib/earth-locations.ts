import { api } from './api';

export interface EarthPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const searchCache = new Map<string, { ts: number; items: EarthPlace[] }>();

// Built-in rich offline Chinese & global real-place index (used only if all live providers fail or as instant supplement)
const BUILTIN_PLACES: EarthPlace[] = [
  { id: 'cn-bj', label: '北京', subtitle: '中国 · 北京市', lat: 39.9042, lon: 116.4074 },
  { id: 'cn-bj-slt', label: '北京 · 三里屯', subtitle: '中国 · 北京市 · 朝阳区', lat: 39.9369, lon: 116.4543 },
  { id: 'cn-bj-gugong', label: '北京 · 故宫', subtitle: '中国 · 北京市 · 东城区', lat: 39.9163, lon: 116.3972 },
  { id: 'cn-bj-hd', label: '北京 · 海淀区', subtitle: '中国 · 北京市 · 海淀区', lat: 39.9599, lon: 116.2980 },
  { id: 'cn-sh', label: '上海', subtitle: '中国 · 上海市', lat: 31.2304, lon: 121.4737 },
  { id: 'cn-sh-af', label: '上海 · 安福路', subtitle: '中国 · 上海市 · 徐汇区', lat: 31.2146, lon: 121.4418 },
  { id: 'cn-sh-wt', label: '上海 · 外滩', subtitle: '中国 · 上海市 · 黄浦区', lat: 31.2400, lon: 121.4903 },
  { id: 'cn-sh-ja', label: '上海 · 静安区', subtitle: '中国 · 上海市 · 静安区', lat: 31.2290, lon: 121.4470 },
  { id: 'cn-sh-pd', label: '上海 · 陆家嘴', subtitle: '中国 · 上海市 · 浦东新区', lat: 31.2397, lon: 121.4998 },
  { id: 'cn-gz', label: '广州', subtitle: '中国 · 广东省 · 广州市', lat: 23.1291, lon: 113.2644 },
  { id: 'cn-gz-dsk', label: '广州 · 东山口', subtitle: '中国 · 广东省 · 广州市 · 越秀区', lat: 23.1243, lon: 113.2952 },
  { id: 'cn-sz', label: '深圳', subtitle: '中国 · 广东省 · 深圳市', lat: 22.5431, lon: 114.0579 },
  { id: 'cn-sz-ns', label: '深圳 · 南山区', subtitle: '中国 · 广东省 · 深圳市 · 南山区', lat: 22.5333, lon: 113.9304 },
  { id: 'cn-sz-bay', label: '深圳 · 深圳湾公园', subtitle: '中国 · 广东省 · 深圳市 · 南山区', lat: 22.5228, lon: 113.9517 },
  { id: 'cn-hz', label: '杭州', subtitle: '中国 · 浙江省 · 杭州市', lat: 30.2741, lon: 120.1551 },
  { id: 'cn-hz-xh', label: '杭州 · 西湖', subtitle: '中国 · 浙江省 · 杭州市 · 西湖区', lat: 30.2431, lon: 120.1502 },
  { id: 'cn-cd', label: '成都', subtitle: '中国 · 四川省 · 成都市', lat: 30.5728, lon: 104.0668 },
  { id: 'cn-cd-tgl', label: '成都 · 太古里', subtitle: '中国 · 四川省 · 成都市 · 锦江区', lat: 30.6531, lon: 104.0827 },
  { id: 'cn-cq', label: '重庆', subtitle: '中国 · 重庆市', lat: 29.4316, lon: 106.9123 },
  { id: 'cn-nj', label: '南京', subtitle: '中国 · 江苏省 · 南京市', lat: 32.0603, lon: 118.7969 },
  { id: 'cn-nj-xwh', label: '南京 · 玄武湖', subtitle: '中国 · 江苏省 · 南京市 · 玄武区', lat: 32.0736, lon: 118.7966 },
  { id: 'cn-su', label: '苏州', subtitle: '中国 · 江苏省 · 苏州市', lat: 31.2989, lon: 120.5853 },
  { id: 'cn-wh', label: '武汉', subtitle: '中国 · 湖北省 · 武汉市', lat: 30.5928, lon: 114.3055 },
  { id: 'cn-xa', label: '西安', subtitle: '中国 · 陕西省 · 西安市', lat: 34.3416, lon: 108.9398 },
  { id: 'cn-cs', label: '长沙', subtitle: '中国 · 湖南省 · 长沙市', lat: 28.2282, lon: 112.9388 },
  { id: 'cn-xm', label: '厦门', subtitle: '中国 · 福建省 · 厦门市', lat: 24.4798, lon: 118.0894 },
  { id: 'cn-qd', label: '青岛', subtitle: '中国 · 山东省 · 青岛市', lat: 36.0671, lon: 120.3826 },
  { id: 'cn-tj', label: '天津', subtitle: '中国 · 天津市', lat: 39.0842, lon: 117.2009 },
  { id: 'cn-zz', label: '郑州', subtitle: '中国 · 河南省 · 郑州市', lat: 34.7466, lon: 113.6253 },
  { id: 'cn-hf', label: '合肥', subtitle: '中国 · 安徽省 · 合肥市', lat: 31.8206, lon: 117.2272 },
  { id: 'cn-km', label: '昆明', subtitle: '中国 · 云南省 · 昆明市', lat: 25.0389, lon: 102.7183 },
  { id: 'cn-dl', label: '大理', subtitle: '中国 · 云南省 · 大理白族自治州', lat: 25.6065, lon: 100.2676 },
  { id: 'cn-lj', label: '丽江', subtitle: '中国 · 云南省 · 丽江市', lat: 26.8550, lon: 100.2278 },
  { id: 'cn-sy', label: '三亚', subtitle: '中国 · 海南省 · 三亚市', lat: 18.2528, lon: 109.5119 },
  { id: 'cn-hk', label: '香港', subtitle: '中国 · 香港特别行政区', lat: 22.3193, lon: 114.1694 },
  { id: 'cn-mo', label: '澳门', subtitle: '中国 · 澳门特别行政区', lat: 22.1987, lon: 113.5439 },
  { id: 'cn-tw', label: '台北', subtitle: '中国 · 台湾省 · 台北市', lat: 25.0330, lon: 121.5654 },
  { id: 'jp-tyo', label: '东京 · 涩谷', subtitle: '日本 · 东京都 · 涩谷区', lat: 35.6595, lon: 139.7004 },
  { id: 'jp-kyo', label: '京都 · 鸭川', subtitle: '日本 · 京都府 · 京都市', lat: 35.0116, lon: 135.7715 },
  { id: 'jp-osa', label: '大阪', subtitle: '日本 · 大阪府 · 大阪市', lat: 34.6937, lon: 135.5023 },
  { id: 'sg-sg', label: '新加坡', subtitle: '新加坡', lat: 1.3521, lon: 103.8198 },
  { id: 'uk-lon', label: '伦敦', subtitle: '英国 · 大伦敦', lat: 51.5074, lon: -0.1278 },
  { id: 'fr-par', label: '巴黎', subtitle: '法国 · 法兰西岛 · 巴黎', lat: 48.8566, lon: 2.3522 },
  { id: 'us-nyc', label: '纽约', subtitle: '美国 · 纽约州 · 纽约市', lat: 40.7128, lon: -74.0060 },
  { id: 'us-sf', label: '旧金山', subtitle: '美国 · 加利福尼亚州 · 旧金山', lat: 37.7749, lon: -122.4194 }
];

interface NominatimRow {
  place_id?: number;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string | undefined>;
}

function formatNominatimRow(item: NominatimRow): EarthPlace | null {
  const addr = item.address ?? {};
  const city = addr.city || addr.town || addr.municipality || addr.state || '';
  const district = addr.city_district || addr.suburb || addr.borough || addr.county || '';
  const roadOrSpot =
    item.name ||
    addr.amenity ||
    addr.tourism ||
    addr.leisure ||
    addr.road ||
    addr.neighbourhood ||
    '';
  const country = addr.country || '';

  const primaryParts: string[] = [];
  if (city && city !== roadOrSpot) primaryParts.push(city.replace(/市$/, ''));
  if (roadOrSpot) primaryParts.push(roadOrSpot);
  else if (district) primaryParts.push(district);

  const label = (primaryParts.join(' · ') || item.display_name?.split(',')[0] || '')
    .trim()
    .slice(0, 40);
  if (!label) return null;

  const subtitleParts = [country, city, district].filter(
    (p, i, arr) => Boolean(p) && arr.indexOf(p) === i
  );
  const subtitle = subtitleParts.join(' · ') || (item.display_name ?? '').slice(0, 60);

  return {
    id: `osm-${item.place_id ?? `${item.lat}-${item.lon}`}`,
    label,
    subtitle,
    lat: Number(item.lat ?? 0),
    lon: Number(item.lon ?? 0)
  };
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function searchOpenMeteo(q: string): Promise<EarthPlace[]> {
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=zh&format=json`;
    const res = await fetchWithTimeout(url, 4000);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id: number;
        name: string;
        country?: string;
        admin1?: string;
        admin2?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    return (data.results ?? []).map((r) => {
      const subParts = [r.country, r.admin1, r.admin2].filter(
        (p, i, arr) => Boolean(p) && p !== r.name && arr.indexOf(p) === i
      );
      return {
        id: `om-${r.id}`,
        label: r.name.slice(0, 40),
        subtitle: subParts.join(' · ') || r.country || '',
        lat: r.latitude,
        lon: r.longitude
      };
    });
  } catch {
    return [];
  }
}

async function searchNominatimDirect(q: string): Promise<EarthPlace[]> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&accept-language=zh-CN,zh,en&limit=6&q=${encodeURIComponent(q)}`;
    const res = await fetchWithTimeout(url, 5000);
    if (!res.ok) return [];
    const rows = (await res.json()) as NominatimRow[];
    return rows.map(formatNominatimRow).filter((x): x is EarthPlace => Boolean(x));
  } catch {
    return [];
  }
}

async function searchPhotonDirect(q: string): Promise<EarthPlace[]> {
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`;
    const res = await fetchWithTimeout(url, 4000);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          osm_id?: number;
          name?: string;
          city?: string;
          state?: string;
          district?: string;
          country?: string;
          street?: string;
        };
      }>;
    };
    const items: EarthPlace[] = [];
    for (const f of data.features ?? []) {
      const p = f.properties ?? {};
      const name = p.name || p.street || p.city || '';
      if (!name) continue;
      const city = p.city && p.city !== name ? p.city.replace(/市$/, '') : '';
      const label = (city ? `${city} · ${name}` : name).slice(0, 40);
      const subtitle = [p.country, p.state, p.city, p.district]
        .filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i)
        .join(' · ');
      const [lon = 0, lat = 0] = f.geometry?.coordinates ?? [];
      items.push({
        id: `ph-${p.osm_id ?? `${lat}-${lon}`}`,
        label,
        subtitle,
        lat,
        lon
      });
    }
    return items;
  } catch {
    return [];
  }
}

function scoreRelevance(query: string, place: EarthPlace): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;

  const label = place.label.toLowerCase();
  const haystack = `${label} ${place.subtitle.toLowerCase()}`;

  // Exact or full substring match in label gets highest priority
  if (label === q) return 100;
  if (label.includes(q)) return 90;
  if (haystack.includes(q)) return 75;

  // For CJK queries (len >= 2): require at least one 2-char contiguous bigram match
  // so bogus 1-char coincidences (e.g. "顶点软件" -> "定点屠宰场") are strictly rejected.
  const hasCjk = /[\u4e00-\u9fff]/.test(q);
  if (hasCjk) {
    const compactQ = q.replace(/\s+/g, '');
    if (compactQ.length < 2) return 0;

    let bigramHits = 0;
    const totalBigrams = compactQ.length - 1;
    for (let i = 0; i < totalBigrams; i++) {
      const bg = compactQ.slice(i, i + 2);
      if (haystack.includes(bg)) bigramHits++;
    }
    if (bigramHits === 0) return 0;

    // Require strong coverage for longer Chinese POI names
    const ratio = bigramHits / totalBigrams;
    if (compactQ.length >= 3 && ratio < 0.5) return 0;
    return Math.round(40 + ratio * 30);
  }

  // For Latin/multi-word queries: every token must appear
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 0 && tokens.every((tok) => haystack.includes(tok))) {
    return 65;
  }
  return 0;
}

async function searchAmapDirect(q: string): Promise<EarthPlace[]> {
  const key = (import.meta.env.VITE_AMAP_KEY as string | undefined)?.trim();
  if (!key) return [];
  try {
    const url = `https://restapi.amap.com/v3/assistant/inputtips?key=${encodeURIComponent(key)}&keywords=${encodeURIComponent(q)}&datatype=all`;
    const res = await fetchWithTimeout(url, 4000);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      status?: string;
      tips?: Array<{
        id?: string;
        name?: string;
        district?: string;
        address?: string | string[];
        location?: string | string[];
      }>;
    };
    if (data.status !== '1' || !Array.isArray(data.tips)) return [];
    const items: EarthPlace[] = [];
    for (const tip of data.tips) {
      const name = typeof tip.name === 'string' ? tip.name.trim() : '';
      if (!name) continue;
      const addrStr = typeof tip.address === 'string' ? tip.address.trim() : '';
      const locStr = typeof tip.location === 'string' ? tip.location.trim() : '';
      const district = typeof tip.district === 'string' ? tip.district.trim() : '';
      // Skip bare query-echo suggestions that have neither district nor coordinates
      if (!district && !locStr) continue;
      const [lonStr, latStr] = locStr.split(',');
      items.push({
        id: `amap-${tip.id || name}`,
        label: name.slice(0, 40),
        subtitle: [district, addrStr].filter(Boolean).join(' · ').slice(0, 60),
        lat: Number(latStr ?? 0),
        lon: Number(lonStr ?? 0)
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function searchEarthLocations(query: string): Promise<EarthPlace[]> {
  const q = query.trim();
  if (!q) return [];

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  // Run Mainland China (AMap) and Global (Open-Meteo zh + Nominatim + Photon) in parallel
  // so searches like "东京" / "Tokyo" / "巴黎" never get swallowed by domestic stores with the same name!
  const [amapDirect, openMeteoItems, nominatimItems, photonItems] = await Promise.all([
    searchAmapDirect(q),
    searchOpenMeteo(q),
    searchNominatimDirect(q),
    searchPhotonDirect(q)
  ]);

  let chinaItems = amapDirect;
  if (chinaItems.length === 0) {
    try {
      const serverRes = await api.searchLocations(q);
      if (!serverRes.fallback && serverRes.items.length > 0) {
        chinaItems = serverRes.items.filter((item) => scoreRelevance(q, item) > 0);
      }
    } catch {
      // ignore
    }
  }

  const lower = q.toLowerCase();
  const builtinMatches = BUILTIN_PLACES.filter(
    (p) => p.label.toLowerCase().includes(lower) || p.subtitle.toLowerCase().includes(lower)
  );

  // Separate high-confidence overseas matches (non-China) from global sources
  const globalPool = [...openMeteoItems, ...nominatimItems, ...photonItems, ...builtinMatches];
  const overseasHits: Array<{ place: EarthPlace; score: number }> = [];
  const otherGlobalHits: Array<{ place: EarthPlace; score: number }> = [];

  for (const item of globalPool) {
    const score = scoreRelevance(q, item);
    if (score <= 0) continue;
    const isChina =
      item.subtitle.includes('中国') ||
      item.subtitle.includes('China') ||
      item.subtitle.includes('香港') ||
      item.subtitle.includes('澳门') ||
      item.subtitle.includes('台湾');
    if (!isChina && score >= 75) {
      overseasHits.push({ place: item, score });
    } else {
      otherGlobalHits.push({ place: item, score });
    }
  }

  overseasHits.sort((a, b) => b.score - a.score);
  otherGlobalHits.sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const merged: EarthPlace[] = [];
  const pushUnique = (item: EarthPlace, limit: number) => {
    if (merged.length >= limit) return;
    const key = `${item.label.trim().toLowerCase()}|${item.subtitle.slice(0, 8).toLowerCase()}`;
    if (!item.label.trim() || seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  };

  // If strong overseas matches exist (e.g. "东京", "Tokyo", "Paris", "New York"), surface top 3 first
  // while still keeping Mainland China AMap POIs right below!
  const hasExactOverseas = overseasHits.some((h) => h.score >= 90);
  if (hasExactOverseas) {
    for (const h of overseasHits.slice(0, 3)) pushUnique(h.place, 8);
    for (const item of chinaItems) pushUnique(item, 8);
    for (const h of overseasHits.slice(3)) pushUnique(h.place, 8);
  } else {
    // Primarily China POI search (e.g. "顶点软件", "安福路") -> AMap first, then any global supplement
    for (const item of chinaItems) pushUnique(item, 8);
    for (const h of overseasHits) pushUnique(h.place, 8);
  }
  for (const h of otherGlobalHits) pushUnique(h.place, 8);

  searchCache.set(cacheKey, { ts: Date.now(), items: merged });
  return merged;
}

export async function reverseEarthLocation(lat: number, lon: number): Promise<EarthPlace | null> {
  // 1. Try browser-direct AMap reverse geocoding first if VITE_AMAP_KEY is set
  const key = (import.meta.env.VITE_AMAP_KEY as string | undefined)?.trim();
  if (key) {
    try {
      const url = `https://restapi.amap.com/v3/geocode/regeo?key=${encodeURIComponent(key)}&location=${encodeURIComponent(`${lon},${lat}`)}&extensions=base`;
      const res = await fetchWithTimeout(url, 4000);
      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          regeocode?: {
            formatted_address?: string;
            addressComponent?: {
              province?: string;
              city?: string | string[];
              district?: string;
              township?: string;
              streetNumber?: { street?: string };
            };
          };
        };
        const comp = data.regeocode?.addressComponent;
        if (data.status === '1' && comp) {
          const city =
            typeof comp.city === 'string' && comp.city ? comp.city : comp.province || '';
          const spot = comp.streetNumber?.street || comp.township || comp.district || '';
          const label = [city.replace(/市$/, ''), spot].filter(Boolean).join(' · ').slice(0, 40);
          if (label) {
            return {
              id: `amap-regeo-${lat}-${lon}`,
              label,
              subtitle: (data.regeocode?.formatted_address ?? '').slice(0, 60),
              lat,
              lon
            };
          }
        }
      }
    } catch {
      // Fall through to backend / Nominatim
    }
  }

  // 2. Try backend (uses server AMAP_KEY if configured)
  try {
    const res = await api.reverseLocation(lat, lon);
    if (res.item?.label) return res.item;
  } catch {
    // Fallback to browser-direct Nominatim reverse
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&accept-language=zh-CN,zh,en&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    const res = await fetchWithTimeout(url, 5000);
    if (!res.ok) return null;
    const row = (await res.json()) as NominatimRow;
    return formatNominatimRow(row);
  } catch {
    return null;
  }
}

import type { AxiosInstance } from 'axios';

type DirectorClient = Pick<AxiosInstance, 'post'>;

export interface DirectorOutlineRequest {
  total_duration: number;
  user_idea: string;
  current_draft?: string | null;
  revision_instruction?: string | null;
}

export interface DirectorOutlineResponse {
  script_draft: string;
  recommended_segments: number;
}

export interface DirectorBreakdownRequest {
  total_duration: number;
  segment_count: number;
  script_draft: string;
  country_codes: string[];
  style_template_ids?: string[];
  custom_style_desc?: string | null;
}

export interface DirectorSegment {
  index: number;
  title: string;
  duration: number;
  timeline_prompt: string;
}

export interface DirectorBreakdownResponse {
  style_node_content: string;
  cultural_node_content: string;
  image_asset_prompts: string;
  segments: DirectorSegment[];
}

/**
 * 全局基础负向词常量（全平台共用这一份定义）
 */
export const GLOBAL_BASE_NEGATIVE_PROMPTS = [
  '伪造新闻台标',
  '虚假新闻水印',
  '虚假采访拼接',
  '乱码文字',
  '字幕遮挡',
  '不可读小字',
  '主体裁切',
];

/**
 * 通用负面提示词去重合并工具：
 * 将所选国家/模板的负面词与全局基础负面词合并去重，统一用英文逗号分隔
 */
export function mergeWithGlobalNegativePrompts(rawPrompts: string[]): string {
  const customTerms = rawPrompts
    .flatMap((raw) => (raw || '').replace(/^负面提示词[：:]\s*/, '').split(/[,，、\n]/))
    .map((s) => s.trim())
    .filter(Boolean);

  if (!customTerms.length) {
    return GLOBAL_BASE_NEGATIVE_PROMPTS.join(', ');
  }

  return Array.from(new Set([...customTerms, ...GLOBAL_BASE_NEGATIVE_PROMPTS])).join(', ');
}

const CN_NUMS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/**
 * 将片段序号 (1~20) 转换为标准中文命名：“片段一” ~ “片段二十”
 */
export function toChineseSegmentTitle(index: number): string {
  if (index >= 1 && index <= 10) return `片段${CN_NUMS[index]}`;
  if (index > 10 && index < 20) return `片段十${CN_NUMS[index % 10]}`;
  if (index === 20) return '片段二十';
  return `片段${index}`;
}

// HTTP 错误直接交给向导展示，保留用户输入。失败时不能生成本地替代结果。
export async function generateDirectorOutline(
  request: DirectorClient,
  convId: string,
  payload: DirectorOutlineRequest
): Promise<DirectorOutlineResponse> {
  const result = await request.post<DirectorOutlineResponse, DirectorOutlineResponse>(
    `/conversations/${encodeURIComponent(convId)}/director/outline`,
    payload
  );
  if (typeof result?.script_draft !== 'string' || !result.script_draft.trim()) {
    throw new Error('未收到有效剧本，原稿已保留，请重试。');
  }
  return result;
}

export async function generateDirectorBreakdown(
  request: DirectorClient,
  convId: string,
  payload: DirectorBreakdownRequest
): Promise<DirectorBreakdownResponse> {
  const { style_template_ids = [], ...fields } = payload;
  const ids = [...new Set(style_template_ids)];
  // 单选兼容旧后端。多选交由后端统一鉴权、合并，不丢弃其余模板。
  const selection = ids.length > 1
    ? { style_template_ids: ids }
    : { style_template_id: ids[0] ?? null };
  const res = await request.post<DirectorBreakdownResponse, DirectorBreakdownResponse>(
    `/conversations/${encodeURIComponent(convId)}/director/breakdown`,
    { ...fields, ...selection }
  );
  if (!Array.isArray(res?.segments) || res.segments.length !== payload.segment_count ||
      res.segments.some(seg => typeof seg?.timeline_prompt !== 'string' || !seg.timeline_prompt.trim() ||
        !Number.isInteger(seg.duration) || seg.duration < 1 || seg.duration > 15) ||
      [res.style_node_content, res.cultural_node_content, res.image_asset_prompts]
        .some(value => typeof value !== 'string' || !value.trim())) {
    throw new Error('分镜结果不完整，请保留当前设置并重试。');
  }
  return {
    ...res,
    segments: res.segments.map((seg, idx) => ({
      ...seg,
      index: idx + 1,
      title: toChineseSegmentTitle(idx + 1),
    })),
    cultural_node_content: `负面提示词：${mergeWithGlobalNegativePrompts([res.cultural_node_content])}`,
  };
}

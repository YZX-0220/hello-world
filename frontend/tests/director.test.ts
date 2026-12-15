import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateDirectorOutline, generateDirectorBreakdown } from '../src/services/director.ts';

const outline = { total_duration: 40, user_idea: '竹编工艺' };
const draft = {
  total_duration: 40, segment_count: 3, script_draft: '清晨从竹林进入工坊，跟随匠人制作并点亮竹灯。',
  country_codes: ['FR'], custom_style_desc: '保留暖光',
};
const response = {
  style_node_content: '暖光', cultural_node_content: '负面提示词：乱码文字、噪声、噪声',
  image_asset_prompts: '竹灯',
  segments: [15, 15, 10].map((duration, i) => ({
    index: i + 1, title: '片段', duration, timeline_prompt: '分镜' + i,
  })),
};

test('分镜请求按选择数量发送单个或多个模板，保留顺序与实际时长', async () => {
  for (const [ids, expected] of [
    [[], { style_template_id: null }],
    [['a'], { style_template_id: 'a' }],
    [['b', 'a', 'b'], { style_template_ids: ['b', 'a'] }],
  ] as const) {
    const client = {
      async post<T, R>(url: string, payload: unknown) {
        assert.equal(url, '/conversations/a%2Fb/director/breakdown');
        assert.deepEqual(payload, { ...draft, ...expected });
        return response as R;
      },
    };
    const plan = await generateDirectorBreakdown(client, 'a/b', { ...draft, style_template_ids: [...ids] });
    assert.deepEqual(plan.segments.map(seg => seg.duration), [15, 15, 10]);
    assert.equal(plan.segments[2]?.title, '片段三');
    assert.equal(plan.cultural_node_content.match(/乱码文字/g)?.length, 1);
    assert.equal(plan.cultural_node_content.match(/噪声/g)?.length, 1);
  }
});

for (const status of [403, 404, 422, 502, undefined]) {
  test('大纲和分镜直接传递错误，不返回模拟结果 ' + (status ?? '网络断开'), async () => {
    const error = { status, message: '请重试', code: status ? 'API_ERROR' : 'NETWORK_ERROR' };
    const client = { async post(): Promise<never> { throw error; } };
    await assert.rejects(generateDirectorOutline(client, 'cid', outline), e => e === error);
    await assert.rejects(generateDirectorBreakdown(client, 'cid', draft), e => e === error);
  });
}

test('即使请求成功，仍拒绝空剧本、缺失片段和无效时长', async () => {
  for (const body of [
    {}, { ...response, segments: [] },
    { ...response, segments: response.segments.map(seg => ({ ...seg, duration: 0 })) },
  ]) {
    const client = { async post<T, R>() { return body as R; } };
    await assert.rejects(generateDirectorOutline(client, 'cid', outline), /未收到有效剧本/);
    await assert.rejects(generateDirectorBreakdown(client, 'cid', draft), /分镜结果不完整/);
  }
});

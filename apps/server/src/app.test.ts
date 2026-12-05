import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createApp } from './app.js';
import { MyDailyDB } from './db.js';
import { LocalDiskStorage } from './storage.js';

async function startTestServer(options?: {
  sendEmail?: Parameters<typeof createApp>[0]['sendEmail'];
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mydaily-test-'));
  const db = new MyDailyDB(':memory:');
  const storage = new LocalDiskStorage(tmpDir, '/uploads');
  const app = createApp({ db, storage, uploadsDir: tmpDir, sendEmail: options?.sendEmail });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    cleanup: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          db.close();
          fs.rmSync(tmpDir, { recursive: true, force: true });
          resolve();
        });
      })
  };
}

test('full MyDaily API lifecycle: auth, tags, entries, backfill, media toggle, search, heatmap & QR login', async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    // 1. Register user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123', nickname: 'Alice' })
    });
    assert.equal(regRes.status, 201);
    const { token, user } = (await regRes.json()) as { token: string; user: { id: string; nickname: string } };
    assert.equal(user.nickname, 'Alice');

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    };

    // 2. Starter tags & curated palette enforcement
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { headers });
    const { tags: starterTags } = (await tagsRes.json()) as { tags: Array<{ id: string; name: string }> };
    assert.equal(starterTags.length, 4);

    const badTagRes = await fetch(`${baseUrl}/api/tags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: '非法色', colorKey: '#00FF00' })
    });
    assert.equal(badTagRes.status, 400);

    const newTagRes = await fetch(`${baseUrl}/api/tags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: '胶片', colorKey: 'celadon' })
    });
    assert.equal(newTagRes.status, 201);
    const { tag: filmTag } = (await newTagRes.json()) as { tag: { id: string } };

    // 3. Upload image pair + create backfilled entry
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const upRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ originalDataUrl: tinyPng, cutoutDataUrl: tinyPng, stickerDataUrl: tinyPng })
    });
    assert.equal(upRes.status, 201);
    const uploaded = (await upRes.json()) as {
      originalUrl: string;
      cutoutUrl: string;
      stickerUrl: string;
    };

    const createRes = await fetch(`${baseUrl}/api/entries`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        content: '秋日午后在窗边拍到一杯拿铁',
        recordedDate: '2026-11-15',
        tagIds: [starterTags[0].id, filmTag.id],
        media: [
          {
            originalUrl: uploaded.originalUrl,
            cutoutUrl: uploaded.cutoutUrl,
            stickerUrl: uploaded.stickerUrl,
            width: 800,
            height: 600,
            subjectBbox: { x: 0.4, y: 0.5, w: 0.35, h: 0.4 },
            displayMode: 'cutout',
            cutoutPosition: 'original_position',
            cutoutMethod: 'auto_subject'
          }
        ]
      })
    });
    assert.equal(createRes.status, 201);
    const { entry } = (await createRes.json()) as {
      entry: { id: string; media: Array<{ id: string; displayMode: string; cutoutPosition: string }> };
    };
    assert.equal(entry.media.length, 1);

    // 4. Toggle displayMode & cutoutPosition after publishing
    const toggleRes = await fetch(`${baseUrl}/api/entries/${entry.id}/media/${entry.media[0].id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ displayMode: 'original', cutoutPosition: 'centered' })
    });
    assert.equal(toggleRes.status, 200);
    const { media: patched } = (await toggleRes.json()) as {
      media: { displayMode: string; cutoutPosition: string };
    };
    assert.equal(patched.displayMode, 'original');
    assert.equal(patched.cutoutPosition, 'centered');

    // 4b. Create a quick text-only entry with locationName & quotedEntryId
    const quoteRes = await fetch(`${baseUrl}/api/entries`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        content: '路过梧桐树下，想起了上次那杯咖啡',
        recordedDate: '2026-11-16',
        locationName: '安福路 · 梧桐咖啡馆',
        quotedEntryId: entry.id,
        tagIds: [starterTags[0].id],
        media: []
      })
    });
    assert.equal(quoteRes.status, 201);
    const { entry: quotedPost } = (await quoteRes.json()) as {
      entry: {
        id: string;
        locationName: string | null;
        quotedEntryId: string | null;
        quotedEntry: { content: string } | null;
      };
    };
    assert.equal(quotedPost.locationName, '安福路 · 梧桐咖啡馆');
    assert.equal(quotedPost.quotedEntryId, entry.id);
    assert.equal(quotedPost.quotedEntry?.content, '秋日午后在窗边拍到一杯拿铁');

    // 4c. Edit published entry (PATCH /api/entries/:id) + location filter + pagination
    const patchEntryRes = await fetch(`${baseUrl}/api/entries/${quotedPost.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        content: '路过梧桐树下，已修改为更喜欢的表达',
        locationName: '武康路 · 街角长椅',
        tagIds: [starterTags[0].id, filmTag.id]
      })
    });
    assert.equal(patchEntryRes.status, 200);
    const { entry: updatedEntry } = (await patchEntryRes.json()) as {
      entry: { content: string; locationName: string | null; tags: Array<{ id: string }> };
    };
    assert.equal(updatedEntry.content, '路过梧桐树下，已修改为更喜欢的表达');
    assert.equal(updatedEntry.locationName, '武康路 · 街角长椅');
    assert.equal(updatedEntry.tags.length, 2);

    const exactLocRes = await fetch(
      `${baseUrl}/api/entries?location=${encodeURIComponent('武康路 · 街角长椅')}`,
      { headers }
    );
    const { entries: exactLocEntries } = (await exactLocRes.json()) as { entries: Array<{ id: string }> };
    assert.equal(exactLocEntries.length, 1);

    const page2Res = await fetch(`${baseUrl}/api/entries?limit=1&offset=1`, { headers });
    const { entries: page2 } = (await page2Res.json()) as { entries: Array<{ id: string }> };
    assert.equal(page2.length, 1);
    assert.equal(page2[0].id, entry.id);

    // 5. Keyword search (content + locationName) + heatmap aggregation
    const searchRes = await fetch(`${baseUrl}/api/entries?q=${encodeURIComponent('拿铁')}`, { headers });
    const { entries: searched } = (await searchRes.json()) as { entries: Array<{ id: string }> };
    assert.equal(searched.length, 1);

    const locSearchRes = await fetch(`${baseUrl}/api/entries?q=${encodeURIComponent('武康路')}`, { headers });
    const { entries: locSearched } = (await locSearchRes.json()) as { entries: Array<{ id: string }> };
    assert.equal(locSearched.length, 1);

    const hmRes = await fetch(`${baseUrl}/api/heatmap?from=2026-11-01&to=2026-11-30`, { headers });
    const { days } = (await hmRes.json()) as {
      days: Array<{ date: string; tags: Array<{ richness: number }> }>;
    };
    assert.equal(days.length, 2);
    const day15 = days.find((d) => d.date === '2026-11-15');
    assert.ok(day15);
    assert.equal(day15.tags.length, 2);
    assert.ok(day15.tags[0].richness > 1.5);

    // 6. QR Login flow (Web creates -> Mini Program confirms -> Web polls & gets JWT)
    const qrCreate = await fetch(`${baseUrl}/api/auth/qr/create`, { method: 'POST' });
    const { ticket } = (await qrCreate.json()) as { ticket: string };
    const qrConfirm = await fetch(`${baseUrl}/api/auth/qr/${ticket}/confirm`, {
      method: 'POST',
      headers,
      body: JSON.stringify({})
    });
    assert.equal(qrConfirm.status, 200);
    const qrPoll = await fetch(`${baseUrl}/api/auth/qr/${ticket}`);
    const qrData = (await qrPoll.json()) as { status: string; token?: string };
    assert.equal(qrData.status, 'confirmed');
    assert.ok(qrData.token);

    // 6b. Personal profile customization & sticker vault
    const stickersRes = await fetch(`${baseUrl}/api/profile/stickers`, { headers });
    assert.equal(stickersRes.status, 200);
    const { stickers } = (await stickersRes.json()) as {
      stickers: Array<{ mediaId: string; entryId: string }>;
    };
    assert.equal(stickers.length, 1);

    const profileRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        nickname: '岚然',
        handle: '@lanran_daily',
        statusText: '☕ 手冲研究中',
        bio: '把生活小物件贴在留白处',
        profileAlign: 'center',
        profileStickers: [{ mediaId: stickers[0].mediaId, xPct: 62.5, yPct: 34, rot: -10, scale: 1.1 }]
      })
    });
    assert.equal(profileRes.status, 200);
    const { user: updatedUser } = (await profileRes.json()) as {
      user: {
        nickname: string;
        handle: string | null;
        statusText: string | null;
        bio: string | null;
        profileAlign: string;
        profileStickers: Array<{ mediaId: string; xPct: number; rot: number }>;
      };
    };
    assert.equal(updatedUser.nickname, '岚然');
    assert.equal(updatedUser.handle, 'lanran_daily');
    assert.equal(updatedUser.profileAlign, 'center');
    assert.equal(updatedUser.profileStickers.length, 1);
    assert.equal(updatedUser.profileStickers[0].rot, -10);

    // 7. Delete entry
    const delRes = await fetch(`${baseUrl}/api/entries/${entry.id}`, { method: 'DELETE', headers });
    assert.equal(delRes.status, 200);
  } finally {
    await cleanup();
  }
});

test('email OTP login, failed delivery rollback, and password reset flow', async () => {
  let shouldFailSend = true;
  const delivered: Array<{ to: string; code: string; purpose: 'login' | 'reset' }> = [];

  const { baseUrl, cleanup } = await startTestServer({
    sendEmail: async (input) => {
      if (shouldFailSend) {
        throw new Error('模拟 SMTP 暂时不可用');
      }
      delivered.push(input);
      return { delivery: 'smtp', providerLabel: 'QQ 邮箱 SMTP' };
    }
  });

  try {
    // 1. Failed delivery returns 502 and rolls back cooldown so immediate retry works
    const failRes = await fetch(`${baseUrl}/api/auth/email-code/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', purpose: 'login' })
    });
    assert.equal(failRes.status, 502);

    shouldFailSend = false;
    const sendRes = await fetch(`${baseUrl}/api/auth/email-code/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', purpose: 'login' })
    });
    assert.equal(sendRes.status, 200);
    const sendBody = (await sendRes.json()) as { ok: boolean; delivery: string; devCode?: string };
    assert.equal(sendBody.ok, true);
    assert.equal(sendBody.delivery, 'smtp');
    assert.equal(sendBody.devCode, undefined);
    assert.equal(delivered.length, 1);

    // 2. Verify code auto-creates new user without password
    const verifyRes = await fetch(`${baseUrl}/api/auth/email-code/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', code: delivered[0].code })
    });
    assert.equal(verifyRes.status, 201);
    const verified = (await verifyRes.json()) as {
      token: string;
      isNewUser: boolean;
      user: { email: string; hasPassword?: boolean };
    };
    assert.equal(verified.isNewUser, true);
    assert.equal(verified.user.email, 'otp-user@example.com');
    assert.equal(verified.user.hasPassword, false);

    // 3. Password login on passwordless user returns clear guidance
    const noPwdLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', password: 'somepassword' })
    });
    assert.equal(noPwdLogin.status, 401);
    const noPwdBody = (await noPwdLogin.json()) as { error: string };
    assert.match(noPwdBody.error, /尚未设置密码/);

    // 4. Reset password via OTP enables password login
    const resetSend = await fetch(`${baseUrl}/api/auth/email-code/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', purpose: 'reset' })
    });
    assert.equal(resetSend.status, 200);
    assert.equal(delivered.length, 2);

    const resetDone = await fetch(`${baseUrl}/api/auth/password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'otp-user@example.com',
        code: delivered[1].code,
        newPassword: 'newpassword123'
      })
    });
    assert.equal(resetDone.status, 200);

    const pwdLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'otp-user@example.com', password: 'newpassword123' })
    });
    assert.equal(pwdLogin.status, 200);
  } finally {
    await cleanup();
  }
});

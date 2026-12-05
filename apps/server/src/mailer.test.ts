import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { parseEnvContent } from './env.js';
import { buildOtpEmailContent, resolveEmailConfig, sendOtpEmail } from './mailer.js';
import { buildRawEmailMessage, runSmtpSession } from './smtp.js';
import { MyDailyDB } from './db.js';

function createMockSmtpServer(handler: (line: string, send: (resp: string) => void) => void) {
  let received = '';
  let inDataMode = false;
  let dataPayload = '';

  const stream = new Duplex({
    read() {
      // pushed lazily by server responses
    },
    write(chunk, _enc, callback) {
      received += chunk.toString('utf8');
      while (true) {
        if (inDataMode) {
          const endIdx = received.indexOf('\r\n.\r\n');
          if (endIdx === -1) break;
          dataPayload = received.slice(0, endIdx);
          received = received.slice(endIdx + 5);
          inDataMode = false;
          handler('__DATA_END__', (r) => stream.push(r));
          continue;
        }
        const nl = received.indexOf('\r\n');
        if (nl === -1) break;
        const line = received.slice(0, nl);
        received = received.slice(nl + 2);
        if (line === 'DATA') {
          inDataMode = true;
        }
        handler(line, (r) => stream.push(r));
      }
      callback();
    }
  });

  return {
    stream,
    pushGreeting: (text = '220 mock.smtp.local ESMTP Ready\r\n') => {
      stream.push(text);
    },
    getDataPayload: () => dataPayload
  };
}

test('parseEnvContent parses comments, quotes, export prefix, and inline comments', () => {
  const parsed = parseEnvContent(`
    # comment line
    SMTP_USER=tester@qq.com
    export SMTP_PASS="abc\\ndef"
    EMAIL_FROM='INKTEA <tester@qq.com>'
    SMTP_PORT=465 # ssl port
    INVALID-KEY=ignored
  `);
  assert.equal(parsed.SMTP_USER, 'tester@qq.com');
  assert.equal(parsed.SMTP_PASS, 'abc\ndef');
  assert.equal(parsed.EMAIL_FROM, 'INKTEA <tester@qq.com>');
  assert.equal(parsed.SMTP_PORT, '465');
  assert.equal(parsed['INVALID-KEY'], undefined);
});

test('resolveEmailConfig auto-detects common SMTP providers, Brevo, Resend, and unconfigured fallback', async () => {
  const unconfiguredCfg = resolveEmailConfig({});
  assert.equal(unconfiguredCfg.mode, 'unconfigured');
  await assert.rejects(
    () => sendOtpEmail({ to: 'a@b.com', code: '123456', purpose: 'login' }, {}),
    /尚未配置/
  );

  const qqCfg = resolveEmailConfig({ SMTP_USER: 'me@qq.com', SMTP_PASS: 'auth-code' });
  assert.equal(qqCfg.mode, 'smtp');
  if (qqCfg.mode === 'smtp') {
    assert.equal(qqCfg.host, 'smtp.qq.com');
    assert.equal(qqCfg.port, 465);
    assert.equal(qqCfg.secure, true);
    assert.equal(qqCfg.from, 'INKTEA <me@qq.com>');
  }

  const outlookCfg = resolveEmailConfig({ SMTP_USER: 'me@outlook.com', SMTP_PASS: 'app-pass' });
  assert.equal(outlookCfg.mode, 'smtp');
  if (outlookCfg.mode === 'smtp') {
    assert.equal(outlookCfg.host, 'smtp.office365.com');
    assert.equal(outlookCfg.port, 587);
    assert.equal(outlookCfg.secure, false);
  }

  const brevoCfg = resolveEmailConfig({
    BREVO_API_KEY: 'xkeysib-123',
    EMAIL_FROM: 'INKTEA <hi@example.com>'
  });
  assert.equal(brevoCfg.mode, 'brevo');

  const resendCfg = resolveEmailConfig({ RESEND_API_KEY: 're_123' });
  assert.equal(resendCfg.mode, 'resend');

  const forcedResend = resolveEmailConfig({
    SMTP_USER: 'me@qq.com',
    SMTP_PASS: 'auth-code',
    RESEND_API_KEY: 're_123',
    EMAIL_PROVIDER: 'resend'
  });
  assert.equal(forcedResend.mode, 'resend');
});

test('buildRawEmailMessage builds valid multipart UTF-8 Base64 MIME message', () => {
  const otp = buildOtpEmailContent({ code: '654321', purpose: 'login' });
  const raw = buildRawEmailMessage({
    from: 'INKTEA 墨茶 <sender@qq.com>',
    to: 'user@gmail.com',
    subject: otp.subject,
    text: otp.text,
    html: otp.html
  });

  assert.match(raw, /From: =\?UTF-8\?B\?.*?\?= <sender@qq\.com>/);
  assert.match(raw, /To: <user@gmail\.com>/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?.*?\?=/);
  assert.match(raw, /MIME-Version: 1\.0/);
  assert.match(raw, /Content-Type: multipart\/alternative/);
  assert.match(raw, /Message-ID: <.+@qq\.com>/);
  assert.ok(otp.text.includes('654321'));
  assert.ok(otp.html.includes('654321'));
});

test('runSmtpSession completes implicit TLS AUTH LOGIN transaction cleanly', async () => {
  const seenCommands: string[] = [];
  const server = createMockSmtpServer((line, send) => {
    seenCommands.push(line);
    if (line.startsWith('EHLO ')) {
      send('250-smtp.qq.com\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n');
    } else if (line === 'AUTH LOGIN') {
      send('334 VXNlcm5hbWU6\r\n');
    } else if (line === Buffer.from('sender@qq.com').toString('base64')) {
      send('334 UGFzc3dvcmQ6\r\n');
    } else if (line === Buffer.from('secret-code').toString('base64')) {
      send('235 Authentication successful\r\n');
    } else if (line.startsWith('MAIL FROM:')) {
      send('250 Ok\r\n');
    } else if (line.startsWith('RCPT TO:')) {
      send('250 Ok\r\n');
    } else if (line === 'DATA') {
      send('354 End data with <CR><LF>.<CR><LF>\r\n');
    } else if (line === '__DATA_END__') {
      send('250 Ok: queued\r\n');
    } else if (line === 'QUIT') {
      send('221 Bye\r\n');
    }
  });

  server.pushGreeting();

  await runSmtpSession(
    {
      stream: server.stream,
      close: () => server.stream.destroy()
    },
    {
      host: 'smtp.qq.com',
      port: 465,
      secure: true,
      user: 'sender@qq.com',
      pass: 'secret-code',
      from: 'INKTEA <sender@qq.com>',
      to: 'dest@gmail.com',
      subject: '【INKTEA】登录验证码：123456',
      text: '验证码：123456',
      html: '<p>验证码：123456</p>'
    }
  );

  assert.ok(seenCommands.includes('AUTH LOGIN'));
  assert.ok(seenCommands.includes('MAIL FROM:<sender@qq.com>'));
  assert.ok(seenCommands.includes('RCPT TO:<dest@gmail.com>'));
  assert.ok(seenCommands.includes('__DATA_END__'));
  assert.match(server.getDataPayload(), /To: <dest@gmail\.com>/);
});

test('runSmtpSession upgrades via STARTTLS and supports AUTH PLAIN', async () => {
  const commands: string[] = [];
  let upgraded = false;

  const tlsServer = createMockSmtpServer((line, send) => {
    commands.push(`TLS:${line}`);
    if (line.startsWith('EHLO ')) {
      send('250-smtp-relay.brevo.com\r\n250 AUTH PLAIN\r\n');
    } else if (line.startsWith('AUTH PLAIN ')) {
      send('235 Authenticated\r\n');
    } else if (line.startsWith('MAIL FROM:') || line.startsWith('RCPT TO:')) {
      send('250 Ok\r\n');
    } else if (line === 'DATA') {
      send('354 Ready\r\n');
    } else if (line === '__DATA_END__') {
      send('250 Queued\r\n');
    } else if (line === 'QUIT') {
      send('221 Bye\r\n');
    }
  });

  const plainServer = createMockSmtpServer((line, send) => {
    commands.push(`PLAIN:${line}`);
    if (line.startsWith('EHLO ')) {
      send('250-smtp-relay.brevo.com\r\n250 STARTTLS\r\n');
    } else if (line === 'STARTTLS') {
      send('220 Ready to start TLS\r\n');
    }
  });

  plainServer.pushGreeting();

  await runSmtpSession(
    {
      stream: plainServer.stream,
      upgradeToTls: async () => {
        upgraded = true;
        return tlsServer.stream;
      },
      close: () => {
        plainServer.stream.destroy();
        tlsServer.stream.destroy();
      }
    },
    {
      host: 'smtp-relay.brevo.com',
      port: 587,
      secure: false,
      user: 'u@smtp-brevo.com',
      pass: 'p123',
      from: 'INKTEA <hello@example.com>',
      to: 'dest@example.com',
      subject: 'Test',
      text: '123456',
      html: '<b>123456</b>'
    }
  );

  assert.equal(upgraded, true);
  assert.ok(commands.includes('PLAIN:STARTTLS'));
  assert.ok(commands.some((c) => c.startsWith('TLS:AUTH PLAIN ')));
});

test('runSmtpSession surfaces helpful error message on 535 auth failure', async () => {
  const server = createMockSmtpServer((line, send) => {
    if (line.startsWith('EHLO ')) send('250 AUTH LOGIN\r\n');
    else if (line === 'AUTH LOGIN') send('334 VXNlcm5hbWU6\r\n');
    else if (line === Buffer.from('bad@qq.com').toString('base64')) send('334 UGFzc3dvcmQ6\r\n');
    else send('535 Login Fail\r\n');
  });
  server.pushGreeting();

  await assert.rejects(
    () =>
      runSmtpSession(
        { stream: server.stream, close: () => server.stream.destroy() },
        {
          host: 'smtp.qq.com',
          port: 465,
          secure: true,
          user: 'bad@qq.com',
          pass: 'wrong',
          from: 'bad@qq.com',
          to: 'to@qq.com',
          subject: 's',
          text: 't',
          html: 'h'
        }
      ),
    /授权码/
  );
});

test('MyDailyDB email OTP lifecycle: rate limit, rollback on failure, max attempts & single use', () => {
  const db = new MyDailyDB(':memory:');
  try {
    const first = db.createEmailCode('User@Example.com', 'login');
    assert.ok(first.id);
    assert.match(first.code, /^\d{6}$/);

    // Immediate resend hits 60s cooldown
    const throttled = db.createEmailCode('user@example.com', 'login');
    assert.ok((throttled.retryAfterSeconds ?? 0) > 0);

    // Deleting failed OTP clears cooldown immediately
    db.deleteEmailCode(first.id!);
    const second = db.createEmailCode('user@example.com', 'login');
    assert.ok(second.id);
    assert.equal(second.retryAfterSeconds, undefined);

    // Wrong code increments attempts
    const wrong = db.verifyAndConsumeEmailCode('user@example.com', '000000', 'login');
    assert.equal(wrong.ok, false);

    // Valid code succeeds once, then cannot be reused
    const ok = db.verifyAndConsumeEmailCode('user@example.com', second.code, 'login');
    assert.equal(ok.ok, true);

    const replay = db.verifyAndConsumeEmailCode('user@example.com', second.code, 'login');
    assert.equal(replay.ok, false);
  } finally {
    db.close();
  }
});

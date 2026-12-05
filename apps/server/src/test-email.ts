import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadServerEnv } from './env.js';
import { resolveEmailConfig, sendOtpEmail } from './mailer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

loadServerEnv(serverRoot);

const targetEmail = process.argv[2]?.trim();
if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
  console.error('用法: npm --workspace @mydaily/server run test:email -- target@example.com');
  process.exit(1);
}

const config = resolveEmailConfig();
console.log(`当前发信通道: ${config.mode} (${config.label})`);

const testCode = '842916';
try {
  const result = await sendOtpEmail({ to: targetEmail, code: testCode, purpose: 'login' });
  console.log(`✅ 测试验证码 (${testCode}) 已通过 ${result.providerLabel} 发送至 ${targetEmail}`);
} catch (err) {
  console.error(`❌ 发送失败: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

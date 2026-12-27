import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, LockKeyhole, LogIn, UserPlus } from 'lucide-react';
import { toast } from '../core/navigation.ts';
import { Btn, Callout, Field, Form, IconBtn, Segments, Toggle } from '../ui/common.tsx';
import { ReadCode } from './Code.tsx';
import { authenticate, changePassword, upgradeAccount, type Session } from './account.ts';
import { renewAccount, setAccount } from './sync.ts';

type Mode = 'login' | 'register' | 'upgrade';
const value = (fd: FormData, name: string) => String(fd.get(name) ?? '');
function newPassword(fd: FormData) {
  const password = value(fd, 'password');
  if (password !== value(fd, 'repeat')) throw Error('两次输入的密码不一致，请再确认一次。');
  return password;
}
function Password({
  name,
  label,
  current = false,
  hint,
}: {
  name: string;
  label: string;
  current?: boolean;
  hint?: string;
}) {
  const [visible, show] = useState(false);
  return (
    <div className="field">
      <label htmlFor={'mg-' + name}>{label}</label>
      <div className="account-secret">
        <input
          id={'mg-' + name}
          name={name}
          required
          type={visible ? 'text' : 'password'}
          spellCheck={false}
          autoCapitalize="none"
          autoComplete={current ? 'current-password' : 'new-password'}
          placeholder={hint ?? '请输入' + label}
        />
        <IconBtn
          icon={visible ? EyeOff : Eye}
          label={(visible ? '隐藏' : '显示') + label}
          onClick={() => show(!visible)}
        />
      </div>
    </div>
  );
}
function NewPassword({ signup = false }: { signup?: boolean }) {
  return (
    <>
      <Password label={signup ? '密码' : '新密码'} name="password" hint="15–128 个字符，可用一句长句" />
      <Password label={signup ? '确认密码' : '确认新密码'} name="repeat" hint="再输入一次密码" />
      <small className="sub">请保存好密码。知隙无法替你重置密码或解密云端资料。</small>
    </>
  );
}
function LegacyIdentity() {
  const [old, fill] = useState('');
  return (
    <>
      <Callout>
        用旧版凭据验证一次，保留原账号和所有云端资料。升级后旧版将退出，换设备只需账号名和新密码。
      </Callout>
      <Field label="旧版账号凭据">
        <input
          type="password"
          name="legacy"
          required
          value={old}
          onChange={(e) => fill(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="粘贴旧版保存的 MG1. 凭据"
        />
      </Field>
      <ReadCode accept={fill} credential />
    </>
  );
}

export function SignIn({ start, review }: { start: 'login' | 'register'; review: () => void }) {
  const [mode, switchTo] = useState<Mode>(start);
  const [name, setName] = useState('');
  const [remember, setRemember] = useState(false);
  const [working, setWorking] = useState(false);
  const signup = mode === 'register',
    upgrade = mode === 'upgrade';
  return (
    <Form
      key={mode}
      className="account-form"
      label={upgrade ? '升级并登录' : signup ? '创建账号' : '登录'}
      icon={upgrade ? LockKeyhole : signup ? UserPlus : LogIn}
      extra={
        mode === 'login' ? (
          <Btn small tone="quiet" disabled={working} onClick={() => switchTo('upgrade')}>
            旧版账号升级
          </Btn>
        ) : undefined
      }
      onSubmit={async (fd) => {
        setWorking(true);
        try {
          const password = mode === 'login' ? value(fd, 'password') : newPassword(fd);
          const result = upgrade
            ? await upgradeAccount(value(fd, 'legacy'), password)
            : await authenticate(mode, value(fd, 'username'), password);
          await setAccount(result, remember);
          toast('已登录 @' + result.name + '。首次同步前请核对资料。', 'ok', {
            label: '核对资料',
            fn: review,
          });
        } finally {
          setWorking(false);
        }
      }}
    >
      <fieldset className="account-fields" disabled={working}>
        {upgrade ? (
          <>
            <Btn icon={ArrowLeft} tone="quiet" small onClick={() => switchTo('login')}>
              返回密码登录
            </Btn>
            <LegacyIdentity />
          </>
        ) : (
          <>
            <Segments
              options={[
                { id: 'login', label: '登录' },
                { id: 'register', label: '创建账号' },
              ]}
              value={mode}
              onChange={switchTo}
              label="知隙账号"
            />
            <Field label="账号名">
              <input
                required
                name="username"
                value={name}
                data-focus
                onChange={(e) => setName(e.target.value)}
                maxLength={32}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={signup ? '4–32 位英文字母、数字或下划线' : '请输入账号名'}
              />
            </Field>
          </>
        )}
        {mode === 'login' ? (
          <Password name="password" label="密码" current />
        ) : (
          <NewPassword signup={signup} />
        )}
        <Toggle
          title="信任这台设备"
          checked={remember}
          onChange={setRemember}
          sub="最长保留登录 30 天。公用设备请关闭。"
        />
        {mode === 'login' && <small className="sub">登录不会自动上传课堂。退出后，本机资料仍会保留。</small>}
      </fieldset>
    </Form>
  );
}

export function ChangePassword({ session }: { session: Session }) {
  const upgrade = !session.passwordSalt;
  return (
    <Form
      label={upgrade ? '升级账号' : '修改密码'}
      icon={LockKeyhole}
      onSubmit={async (fd) => {
        const password = newPassword(fd);
        await renewAccount(session, () =>
          upgrade
            ? upgradeAccount(value(fd, 'legacy'), password, session)
            : changePassword(session, value(fd, 'current'), password),
        );
        toast('密码已更新，其他设备需重新登录。');
      }}
    >
      <input type="hidden" name="username" autoComplete="username" value={session.name} />
      {upgrade ? (
        <LegacyIdentity />
      ) : (
        <>
          <Callout>修改 @{session.name} 的密码后，其他设备需重新登录。已同步的资料和本机设置不变。</Callout>
          <Password label="当前密码" name="current" current />
        </>
      )}
      <NewPassword />
    </Form>
  );
}

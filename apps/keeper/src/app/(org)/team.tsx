import { useState } from 'react'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Choice, Field, Loading, Problem, Screen, T } from '@/ui'

type MemberRole = 'admin' | 'auditor'
export default function Team() {
  const { role, signOut, announce } = useStore(), admin = role === 'admin'
  const { value, error, reload } = useLoad(async () => ({ org: await api<{ name: string; email: string }>('GET', '/org'), members: admin ? await api<{ id: string; email: string; role: MemberRole }[]>('GET', '/org/members') : [] }))
  const [adding, setAdding] = useState(false), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [as, setAs] = useState<MemberRole>('auditor'), [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null)
  const add = async () => {
    setBusy(true); setFailed(null)
    try { await api('POST', '/org/members', { email: email.trim(), password, role: as }); announce('Member added.'); setAdding(false); setEmail(''); setPassword(''); await reload() } catch (e) { setFailed(e) } finally { setBusy(false) }
  }
  return (
    <Screen top>
      <T kind="title">Account</T><Problem error={error} retry={reload} />
      {value ? <Card><T kind="strong">{value.org.name}</T><T kind="small">{value.org.email}, {admin ? 'administrator' : 'auditor'}</T></Card> : error ? null : <Loading />}
      {admin && value ? <Card><T kind="heading">Members</T>{value.members.map((m) => <T key={m.id}>{m.email}, {m.role === 'admin' ? 'administrator' : 'auditor'}</T>)}
        {adding ? <><Choice<MemberRole> label="Role" value={as} onChange={setAs} options={[{ value: 'auditor', label: 'Auditor, reads only' }, { value: 'admin', label: 'Administrator' }]} />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" /><Field label="First password" hint="At least 10 characters" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
          <Problem error={failed} /><Button label="Add member" busy={busy} disabled={!email || password.length < 10} onPress={add} /><Button kind="plain" label="Cancel" onPress={() => setAdding(false)} /></>
          : <Button kind="quiet" icon="add" label="Add a member" onPress={() => setAdding(true)} />}</Card> : null}
      <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
    </Screen>
  )
}

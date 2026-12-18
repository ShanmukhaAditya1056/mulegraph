import { api } from './helpers';
import { lastSimulatedSms } from '../src/lib/sms';

/** Authorization header for a fake verified customer; `ago` makes the token that many seconds old. */
export const cust = (uid: string, ago = 0) => ({ Authorization: `Bearer verified:${uid}${ago ? ':' + ago : ''}`, 'X-Client': 'web' });
export const register = (uid: string, name = 'Asha Rao') => api().post('/api/auth/customer/register-complete').set(cust(uid)).send({ displayName: name });

/** Registers a customer and verifies their phone (the number a bank-sim account is registered to). */
export const customerWithPhone = async (uid: string, phone10: string) => {
  await register(uid).expect(201);
  await api().post('/api/customer/me/phone/start').set(cust(uid)).send({ phone: phone10 }).expect(202);
  const code = /code is (\d{6})/.exec(lastSimulatedSms(`+91${phone10.slice(-10)}`)!.text)![1];
  await api().post('/api/customer/me/phone/confirm').set(cust(uid)).send({ code }).expect(200);
};

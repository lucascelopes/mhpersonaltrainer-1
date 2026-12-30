import assert from 'node:assert/strict';
import test from 'node:test';
import backend from '../../firebase/custom_cloud_functions/profile_role.js';
import { classifyPersonalProfile as webProfile } from './profileRole.ts';
import { classifyPersonalProfile as nativeProfile } from '../../mh-personal-trainer-react-native/src/utils/profileRole.ts';

const cases = [
  ['explicit student', { accountType: ' Aluno ', professorAccount: true }, 'aluno'],
  ['linked student', { personalAccountId: 'personal-example', professorAccount: true }, 'aluno'],
  ['legacy student with a text link', { personalAccount: 'personal-example', professorAccount: true }, 'aluno'],
  ['legacy student profile', { objetivoNoApp: 'Força', peso: 70, professorAccount: 'true' }, 'aluno'],
  ['legacy student with empty professional defaults', {
    objetivoNoApp: 'Força', professorAccount: true, stripeAtivo: false, servicos: [], bio: ' ',
  }, 'aluno'],
  ['explicit personal with training preferences', { accountType: ' Personal ', equipamento: 'Halteres' }, 'personal'],
  ['legacy professional profile', { professorAccount: 'true', peso: 70, cref: 'example' }, 'personal'],
  ['legacy profile awaiting role resolution', { codigoPersonal: 1234 }, 'legacy'],
];

for (const [label, fields, expected] of cases) {
  test(label, () => {
    assert.equal(webProfile(fields), expected);
    assert.equal(nativeProfile(fields), expected);
    assert.equal(backend.classifyPersonalProfile(fields), expected);
  });
}

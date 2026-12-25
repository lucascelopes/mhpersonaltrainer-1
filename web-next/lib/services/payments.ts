import type { UserRole } from '@/lib/types/user';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || process.env.EXPO_PUBLIC_API_URL || '';
const STRIPE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
const STRIPE_FUNCTIONS_BASE_URL =
  process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === 'true' &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === 'demo-mhportal-qa'
    ? 'http://127.0.0.1:5001/demo-mhportal-qa/southamerica-east1'
    : process.env.NEXT_PUBLIC_STRIPE_FUNCTIONS_URL || process.env.EXPO_PUBLIC_STRIPE_FUNCTIONS_URL || '';
const SUBSCRIPTION_FUNCTIONS_BASE_URL = STRIPE_FUNCTIONS_BASE_URL ||
  (!API_BASE_URL && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === 'profissions-2746d'
    ? 'https://southamerica-east1-profissions-2746d.cloudfunctions.net'
    : '');
const STRIPE_SUBSCRIPTION_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_SUBSCRIPTION_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_SUBSCRIPTION_ENDPOINT ||
  'createInscricao';
const STRIPE_CONNECT_STATUS_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_CONNECT_STATUS_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_CONNECT_STATUS_ENDPOINT ||
  'stripeConnectStatus';
const STRIPE_CONNECT_ONBOARDING_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_CONNECT_ONBOARDING_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_CONNECT_ONBOARDING_ENDPOINT ||
  'createAndVerifyStripeAccount';
const STRIPE_CHECKOUT_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_CHECKOUT_ENDPOINT ||
  'createCheckoutSession';
const STRIPE_SETUP_INTENT_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_SETUP_INTENT_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_SETUP_INTENT_ENDPOINT ||
  'createSetupIntent';
const STRIPE_SUBSCRIPTION_STATUS_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_SUBSCRIPTION_STATUS_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_SUBSCRIPTION_STATUS_ENDPOINT ||
  'subscriptionStatus';
const STRIPE_CANCEL_SUBSCRIPTION_ENDPOINT =
  process.env.NEXT_PUBLIC_STRIPE_CANCEL_SUBSCRIPTION_ENDPOINT ||
  process.env.EXPO_PUBLIC_STRIPE_CANCEL_SUBSCRIPTION_ENDPOINT ||
  'cancelSubscription';

function buildStripeFunctionUrl(endpoint: string, baseUrl = STRIPE_FUNCTIONS_BASE_URL): string {
  const base = baseUrl.replace(/\/+$/, '');
  const path = endpoint.replace(/^\/+/, '');
  return `${base}/${path}`;
}

function buildSubscriptionPayload(
  userId: string,
  email: string,
  name: string,
  priceId: string
) {
  const useAlunoPayload = STRIPE_SUBSCRIPTION_ENDPOINT.toLowerCase().includes('aluno');
  if (useAlunoPayload) {
    return { email, nome: name, price_id: priceId, userId };
  }
  return { userId, email, name, priceId };
}

interface PaymentIntent {
  clientSecret: string;
  paymentIntentId: string;
}

interface SubscriptionResult {
  subscriptionId: string;
  clientSecret?: string;
  customerId?: string;
  ephemeralKey?: string;
  status?: string;
}

export function extractSubscriptionDetails(data: any): Partial<SubscriptionResult> {
  if (!data) return {};
  const subscription = data.subscription ?? data;
  const latestInvoice = subscription.latest_invoice ?? data.latest_invoice;
  const paymentIntent =
    latestInvoice?.payment_intent ?? data.payment_intent ?? data.paymentIntent ?? data.paymentIntentId;
  const clientSecret =
    data.clientSecret ??
    data.client_secret ??
    data.paymentIntentClientSecret ??
    paymentIntent?.client_secret ??
    paymentIntent?.clientSecret;
  const subscriptionId = data.subscriptionId ?? data.subscription_id ?? subscription?.id;
  const customerId = data.customerId ?? data.customer_id ?? subscription?.customer ?? data.customer;
  const ephemeralKey = data.ephemeralKey ?? data.ephemeral_key;
  const status = data.status ?? subscription?.status;

  return { clientSecret, subscriptionId, customerId, ephemeralKey, status };
}

export interface StripeConnectStatus {
  accountId?: string;
  chargesEnabled: boolean;
  payoutsEnabled?: boolean;
  detailsSubmitted?: boolean;
  requirements?: {
    disabledReason?: string | null;
    currentDeadline?: number | null;
  };
}

export interface StripeConnectOnboardingPayload {
  userId?: string;
  accountId?: string;
  email: string;
  firstName: string;
  lastName: string;
  cpf: string;
  dobDay: string;
  dobMonth: string;
  dobYear: string;
  addressLine1: string;
  addressCity: string;
  addressState: string;
  addressPostalCode: string;
  phone: string;
  ip?: string;
  productDescription?: string;
  routingNumber?: string;
  accountNumber?: string;
  documentFront?: string;
  documentBack?: string;
  returnUrl?: string;
  refreshUrl?: string;
}

export interface StripeConnectOnboardingResult {
  accountId?: string;
  success?: boolean;
  url?: string;
}

interface StripeCheckoutResult {
  checkoutUrl?: string;
  sessionId?: string;
  paymentIntentId?: string;
  status?: string;
}

interface SetupIntentResult {
  setupIntentClientSecret: string;
  customerId?: string;
  ephemeralKey?: string;
}

export async function createPaymentIntent(
  amount: number,
  currency: string = 'brl',
  customerId?: string
): Promise<{ data: PaymentIntent | null; error: string | null }> {
  try {
    if (!API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    const response = await fetch(`${API_BASE_URL}/api/payments/create-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, currency, customerId }),
    });

    if (!response.ok) throw new Error('Failed to create payment intent');

    const data = await response.json();
    if (data?.error) {
      const message = data?.details ? `${data.error}: ${data.details}` : data.error;
      return { data: null, error: message };
    }
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createSubscription(
  userId: string,
  email: string,
  name: string,
  priceId: string
): Promise<{ data: SubscriptionResult | null; error: string | null }> {
  try {
    if (!STRIPE_FUNCTIONS_BASE_URL && !API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    if (!STRIPE_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('Stripe functions URL not configured');
    }
    const subscriptionUrl = STRIPE_FUNCTIONS_BASE_URL
      ? buildStripeFunctionUrl(STRIPE_SUBSCRIPTION_ENDPOINT)
      : `${API_BASE_URL}/api/payments/create-subscription`;
    const payload = STRIPE_FUNCTIONS_BASE_URL
      ? buildSubscriptionPayload(userId, email, name, priceId)
      : { userId, email, name, priceId };
    const response = await fetch(subscriptionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error('Failed to create subscription');

    const data = await response.json();
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createSetupIntent(
  email: string,
  name: string,
  customerId?: string
): Promise<{ data: SetupIntentResult | null; error: string | null }> {
  try {
    if (!STRIPE_FUNCTIONS_BASE_URL) {
      throw new Error('Stripe functions URL not configured');
    }
    const response = await fetch(buildStripeFunctionUrl(STRIPE_SETUP_INTENT_ENDPOINT), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name, customerId }),
    });

    if (!response.ok) throw new Error('Failed to create setup intent');

    const data = await response.json();
    if (data?.error) {
      const message = data?.details ? `${data.error}: ${data.details}` : data.error;
      return { data: null, error: message };
    }
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function cancelSubscription(
  subscriptionId: string
): Promise<{ success: boolean; error: string | null; currentPeriodEnd?: number | string }> {
  try {
    if (!SUBSCRIPTION_FUNCTIONS_BASE_URL && !API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    if (!SUBSCRIPTION_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('Stripe functions URL not configured');
    }
    const endpoint = SUBSCRIPTION_FUNCTIONS_BASE_URL
      ? buildStripeFunctionUrl(STRIPE_CANCEL_SUBSCRIPTION_ENDPOINT, SUBSCRIPTION_FUNCTIONS_BASE_URL)
      : `${API_BASE_URL}/api/payments/cancel-subscription`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getFirebaseAuth().currentUser?.getIdToken() || ''}` },
      body: JSON.stringify({ subscriptionId }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success !== true || data.cancelAtPeriodEnd !== true) {
      throw new Error(data.error || 'Não foi possível cancelar a assinatura.');
    }

    const period = data.currentPeriodEnd;
    return {
      success: true, error: null,
      currentPeriodEnd: typeof period === 'number' || typeof period === 'string' ? period : undefined,
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function openBillingPortal(): Promise<string> {
  const token = await getFirebaseAuth().currentUser?.getIdToken();
  if (!token || !SUBSCRIPTION_FUNCTIONS_BASE_URL) throw new Error('Entre na conta para gerenciar a cobrança.');
  const response = await fetch(buildStripeFunctionUrl(STRIPE_CANCEL_SUBSCRIPTION_ENDPOINT, SUBSCRIPTION_FUNCTIONS_BASE_URL), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'portal' }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok && /^subscriptionId ausente\.?$/i.test(data.error ?? '')) {
    throw new Error('O portal do Stripe está indisponível no momento. Se precisar acessar faturas ou cartões, fale com o suporte financeiro.');
  }
  if (!response.ok || !data.url) throw new Error(data.error || 'Não foi possível abrir o portal.');
  const url = new URL(data.url);
  if (url.protocol !== 'https:' || url.hostname !== 'billing.stripe.com') {
    throw new Error('O endereço de gerenciamento de cobrança está indisponível.');
  }
  return url.href;
}

export async function getSubscriptionStatus(
  userId: string
): Promise<{ data: any | null; error: string | null; retryable?: boolean }> {
  try {
    if (!SUBSCRIPTION_FUNCTIONS_BASE_URL && !API_BASE_URL) {
      throw new Error('A consulta de cobrança está indisponível.');
    }
    if (!SUBSCRIPTION_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('A consulta de cobrança está indisponível.');
    }

    if (SUBSCRIPTION_FUNCTIONS_BASE_URL) {
      const token = await getFirebaseAuth().currentUser?.getIdToken();
      if (!token) throw new Error('Entre na conta para consultar a assinatura.');
      const response = await fetch(buildStripeFunctionUrl(STRIPE_SUBSCRIPTION_STATUS_ENDPOINT, SUBSCRIPTION_FUNCTIONS_BASE_URL), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return {
        data: null, error: data.error || 'Não foi possível consultar a assinatura.',
        retryable: response.status >= 500 || response.status === 429,
      };
      return { data, error: null };
    }

    const response = await fetch(`${API_BASE_URL}/api/payments/subscription/${userId}`);

    if (!response.ok) return {
      data: null, error: 'Não foi possível consultar a assinatura.',
      retryable: response.status >= 500 || response.status === 429,
    };

    const data = await response.json();
    return { data, error: null };
  } catch (error: any) {
    const unreachable = error instanceof TypeError;
    return {
      data: null, error: unreachable ? 'Não foi possível conectar ao serviço de cobrança.' : error.message,
      retryable: unreachable,
    };
  }
}

export async function fetchInvoices(
  userId: string
): Promise<{ data: any[] | null; error: string | null }> {
  try {
    if (!API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    const response = await fetch(`${API_BASE_URL}/api/payments/invoices/${userId}`);

    if (!response.ok) throw new Error('Failed to fetch invoices');

    const data = await response.json();
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchStripeConnectStatus(
  userId: string,
  accountId?: string
): Promise<{ data: StripeConnectStatus | null; error: string | null }> {
  try {
    if (!STRIPE_FUNCTIONS_BASE_URL && !API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    if (!STRIPE_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('Stripe functions URL not configured');
    }
    const statusUrl = STRIPE_FUNCTIONS_BASE_URL
      ? buildStripeFunctionUrl(STRIPE_CONNECT_STATUS_ENDPOINT)
      : `${API_BASE_URL}/api/payments/stripe-connect-status`;
    const response = await fetch(statusUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, accountId }),
    });

    if (!response.ok) throw new Error('Failed to fetch Stripe status');

    const data = await response.json();
    const normalized: StripeConnectStatus = {
      accountId: data.accountId || data.id || accountId,
      chargesEnabled: Boolean(data.chargesEnabled ?? data.charges_enabled ?? false),
      payoutsEnabled: data.payoutsEnabled ?? data.payouts_enabled,
      detailsSubmitted: data.detailsSubmitted ?? data.details_submitted,
      requirements: data.requirements
        ? {
            disabledReason: data.requirements.disabledReason || data.requirements.disabled_reason || null,
            currentDeadline: data.requirements.currentDeadline || data.requirements.current_deadline || null,
          }
        : undefined,
    };
    return { data: normalized, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function submitStripeConnectOnboarding(
  payload: StripeConnectOnboardingPayload
): Promise<{ data: StripeConnectOnboardingResult | null; error: string | null }> {
  try {
    if (!API_BASE_URL && !STRIPE_FUNCTIONS_BASE_URL) {
      throw new Error('API URL not configured');
    }
    if (!STRIPE_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('Stripe functions URL not configured');
    }
    const endpoint = STRIPE_CONNECT_ONBOARDING_ENDPOINT.replace(/^\/+/, '');
    const onboardingUrl = STRIPE_FUNCTIONS_BASE_URL
      ? buildStripeFunctionUrl(endpoint)
      : `${API_BASE_URL.replace(/\/+$/, '')}/${endpoint}`;
    const body = new URLSearchParams();
    Object.entries(payload).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        body.append(key, String(value));
      }
    });
    const response = await fetch(onboardingUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!response.ok) throw new Error('Failed to submit onboarding');
    const data = await response.json();
    return {
      data: {
        accountId: data.accountId || data.account_id,
        success: data.success ?? data.ok,
        url: data.url || data.onboardingUrl || data.accountLink,
      },
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createStripeCheckoutSession(payload: {
  amount: number;
  currency?: string;
  studentId: string;
  personalId: string;
  paymentId: string;
  destinationAccountId?: string;
  applicationFeeAmount?: number;
  description?: string;
}): Promise<{ data: StripeCheckoutResult | null; error: string | null }> {
  try {
    if (!STRIPE_FUNCTIONS_BASE_URL && !API_BASE_URL) {
      throw new Error('API URL not configured');
    }
    if (!STRIPE_FUNCTIONS_BASE_URL && API_BASE_URL.includes('api.stripe.com')) {
      throw new Error('Stripe functions URL not configured');
    }
    const checkoutUrl = STRIPE_FUNCTIONS_BASE_URL
      ? buildStripeFunctionUrl(STRIPE_CHECKOUT_ENDPOINT)
      : `${API_BASE_URL}/api/payments/create-checkout`;
    const response = await fetch(checkoutUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error('Failed to create checkout session');

    const data = await response.json();
    return {
      data: {
        checkoutUrl: data.checkoutUrl || data.url,
        sessionId: data.sessionId || data.id,
        paymentIntentId: data.paymentIntentId || data.payment_intent,
        status: data.status,
      },
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export const subscriptionPlans = [
  {
    id: 'mensal',
    name: 'Mensal',
    price: 30,
    interval: '/mes',
    priceId: 'price_1RjKmIP3w93hGHYvwnQ25m13',
    highlight: true,
    features: [
      'Acesso completo ao app',
      'Historico de treinos',
      'Chat com IA para perguntas',
      'Insights IA personalizados',
      'Relatorios inteligentes',
      'Analise postural com IA',
    ],
  },
  {
    id: 'bimestral',
    name: 'Bimestral',
    price: 54,
    interval: '/bimestre',
    priceId: 'price_1RQ5T8P3w93hGHYvCfnTTdnp',
    features: [
      'Acesso completo ao app',
      'Historico de treinos',
      'Chat com IA para perguntas',
      'Insights IA personalizados',
      'Relatorios inteligentes',
      'Analise postural com IA',
    ],
  },
  {
    id: 'semestral',
    name: 'Semestral',
    price: 150,
    interval: '/6 meses',
    priceId: 'price_1RQ5T8P3w93hGHYve8VegKff',
    features: [
      'Acesso completo ao app',
      'Historico de treinos',
      'Chat com IA para perguntas',
      'Insights IA personalizados',
      'Relatorios inteligentes',
      'Analise postural com IA',
    ],
  },
  {
    id: 'anual',
    name: 'Anual',
    price: 300,
    interval: '/ano',
    priceId: 'price_1RQ5T8P3w93hGHYvld6PCdaY',
    features: [
      'Acesso completo ao app',
      'Historico de treinos',
      'Chat com IA para perguntas',
      'Insights IA personalizados',
      'Relatorios inteligentes',
      'Analise postural com IA',
    ],
  },
];

type SubscriptionOffer = Pick<
  (typeof subscriptionPlans)[number],
  'id' | 'name' | 'price' | 'interval' | 'features' | 'highlight'
>;

const studentOffer: SubscriptionOffer = {
  id: 'aluno-mensal',
  name: 'Assistente Premium',
  price: 24.99,
  interval: '/mês',
  features: [
    'Assistente de IA mesmo sem personal',
    'Ajuda com treinos, ajustes e dúvidas',
    'Uso ilimitado dos recursos de IA',
  ],
};

export function getSubscriptionOffers(role: UserRole | null): SubscriptionOffer[] {
  if (role === 'aluno') return [studentOffer];
  if (role === 'personal' || role === 'professor') return subscriptionPlans;
  return [];
}

let checkoutFunctions: ReturnType<typeof getFunctions> | undefined;

export async function openSubscriptionCheckout(plan: string): Promise<string> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser) throw new Error('Entre na conta para assinar.');
  if (!checkoutFunctions) {
    checkoutFunctions = getFunctions(auth.app, 'southamerica-east1');
    if (process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === 'true' &&
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === 'demo-mhportal-qa') {
      connectFunctionsEmulator(checkoutFunctions, '127.0.0.1', 5001);
    }
  }
  const callable = httpsCallable<{ plan: string }, { url: string }>(checkoutFunctions, 'createWebSubscriptionCheckout');
  try {
    const { data } = await callable({ plan });
    const url = new URL(data.url);
    if (url.protocol === 'https:' && url.hostname === 'checkout.stripe.com') return url.href;
  } catch (error) {
    if (error instanceof Error && 'code' in error && [
      'functions/failed-precondition', 'functions/permission-denied', 'functions/unauthenticated',
      'functions/invalid-argument',
    ].includes(String(error.code))) throw error;
  }
  throw new Error('Não foi possível abrir o pagamento. Tente novamente ou fale com o suporte financeiro.');
}

export function formatCurrency(value: number, currency: string = 'BRL'): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
  }).format(value);
}
import { getFirebaseAuth } from './firebase';

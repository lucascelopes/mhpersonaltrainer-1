const { getApps, initializeApp } = require("firebase-admin/app");
if (getApps().length === 0) {
  initializeApp();
}

const createInscricao = require("./create_inscricao.js");
exports.createInscricao = createInscricao.createInscricao;
exports.createNativeSubscription = require("./create_native_subscription").createNativeSubscription;

const createSetupIntent = require("./create_setup_intent.js");
exports.createSetupIntent = createSetupIntent.createSetupIntent;

const stripeConnectStatus = require("./stripe_connect_status.js");
exports.stripeConnectStatus = stripeConnectStatus.stripeConnectStatus;

const createCheckoutSession = require("./create_checkout_session.js");
exports.createCheckoutSession = createCheckoutSession.createCheckoutSession;

const createAndVerifyStripeAccount = require("./create_and_verify_stripe_account.js");
exports.createAndVerifyStripeAccount =
  createAndVerifyStripeAccount.createAndVerifyStripeAccount;

const subscriptionStatus = require("./subscription_status.js");
exports.subscriptionStatus = subscriptionStatus.subscriptionStatus;

const webSubscriptionCheckout = require("./web_subscription_checkout.js");
exports.createWebSubscriptionCheckout = webSubscriptionCheckout.createWebSubscriptionCheckout;

const cancelSubscription = require("./cancel_subscription.js");
exports.cancelSubscription = cancelSubscription.cancelSubscription;

const stripeWebhook = require("./stripe_webhook.js");
exports.stripeWebhook = stripeWebhook.stripeWebhook;

const openRouterAi = require("./openrouter_ai.js");
exports.webAssistantReply = openRouterAi.webAssistantReply;
exports.openrouterGenerateText = openRouterAi.openrouterGenerateText;
exports.openrouterCountTokens = openRouterAi.openrouterCountTokens;
exports.openrouterTextFromImage = openRouterAi.openrouterTextFromImage;
exports.AIparaconversarcomosusers = openRouterAi.AIparaconversarcomosusers;

const emailAdmin = require("./email_admin.js");
exports.adminEmailInbox = emailAdmin.adminEmailInbox;
exports.adminEmailMessage = emailAdmin.adminEmailMessage;
exports.adminEmailSend = emailAdmin.adminEmailSend;

const aiProgressPlanner = require("./ai_progress_planner.js");
exports.reviewPremiumStudentsWeekly =
  aiProgressPlanner.reviewPremiumStudentsWeekly;
exports.reviewProgressOnWorkoutCompletion =
  aiProgressPlanner.reviewProgressOnWorkoutCompletion;

const personalNotifications = require("./personal_notifications.js");
exports.notifyPersonalOnStudentLinkChange =
  personalNotifications.notifyPersonalOnStudentLinkChange;
exports.notifyPersonalOnWorkoutCompletion =
  personalNotifications.notifyPersonalOnWorkoutCompletion;
exports.notifyPersonalOnFeedbackCreated =
  personalNotifications.notifyPersonalOnFeedbackCreated;
exports.notifyPersonalOnOnlineEvaluationCreated =
  personalNotifications.notifyPersonalOnOnlineEvaluationCreated;
exports.notifyPersonalOnPersonalizedEvaluationCreated =
  personalNotifications.notifyPersonalOnPersonalizedEvaluationCreated;
exports.notifyPersonalOnPosturalEvaluationCreated =
  personalNotifications.notifyPersonalOnPosturalEvaluationCreated;
exports.notifyPersonalOnPhysicalEvaluationCreated =
  personalNotifications.notifyPersonalOnPhysicalEvaluationCreated;
exports.notifyPersonalOnStudentMessage =
  personalNotifications.notifyPersonalOnStudentMessage;

const notificationAiDispatcher = require("./notification_ai_dispatcher.js");
exports.runNotificationAssistantAutoDispatch =
  notificationAiDispatcher.runNotificationAssistantAutoDispatch;

const personalInvites = require('./personal_invites.js');
exports.previewPersonalInvite = personalInvites.previewPersonalInvite;
exports.listAgendaFitProfessionals = personalInvites.listAgendaFitProfessionals;
exports.registerStudentWithInvite = personalInvites.registerStudentWithInvite;
exports.claimPersonalInvite = personalInvites.claimPersonalInvite;
exports.listPersonalStudents = personalInvites.listPersonalStudents;
exports.setPersonalStudentStatus = personalInvites.setPersonalStudentStatus;
exports.ensurePersonalIdentity = personalInvites.ensurePersonalIdentity;

const academyRegistration = require('./academy_registration.js');
exports.registerAcademyWithCode = academyRegistration.registerAcademyWithCode;

const scheduleBooking = require('./schedule_booking.js');
exports.bookWebAppointment = scheduleBooking.bookWebAppointment;

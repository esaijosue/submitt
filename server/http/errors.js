import { MESSAGES } from '../constants/messages.es.js';

export class AppError extends Error {
  constructor(status, message, code = 'APP_ERROR') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export const httpError = {
  badRequest: (msg) => new AppError(400, msg, 'BAD_REQUEST'),
  unauthorized: (msg = MESSAGES.auth.unauthenticated) => new AppError(401, msg, 'UNAUTHORIZED'),
  paymentRequired: (msg = MESSAGES.apply.noCredits) => new AppError(402, msg, 'PAYMENT_REQUIRED'),
  forbidden: (msg = MESSAGES.auth.adminRequired) => new AppError(403, msg, 'FORBIDDEN'),
  notFound: (msg = MESSAGES.server.routeNotFound) => new AppError(404, msg, 'NOT_FOUND'),
  conflict: (msg) => new AppError(409, msg, 'CONFLICT'),
  payloadTooLarge: (msg = MESSAGES.server.payloadTooLarge) => new AppError(413, msg, 'PAYLOAD_TOO_LARGE'),
  unprocessable: (msg) => new AppError(422, msg, 'UNPROCESSABLE'),
  rateLimited: (msg = MESSAGES.server.rateLimited) => new AppError(429, msg, 'RATE_LIMITED'),
  badGateway: (msg) => new AppError(502, msg, 'BAD_GATEWAY')
};

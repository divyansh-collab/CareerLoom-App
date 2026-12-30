import { AppError } from '../utils/errors.js';

export const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const formatted = result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    return next(new AppError(formatted[0]?.message || 'Validation failed.', 400, 'VALIDATION_ERROR', formatted));
  }
  req[source] = result.data;
  return next();
};

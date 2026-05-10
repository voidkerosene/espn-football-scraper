export class UpstreamError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "UpstreamError";
    this.status = options.status ?? 502;
    this.upstreamStatus = options.upstreamStatus;
    this.url = options.url;
    this.details = options.details;
  }
}

export class UpstreamForbiddenError extends UpstreamError {
  constructor(message, options = {}) {
    super(message, { ...options, status: 403 });
    this.name = "UpstreamForbiddenError";
  }
}

export class NotFoundError extends Error {
  constructor(message, details) {
    super(message);
    this.name = "NotFoundError";
    this.status = 404;
    this.details = details;
  }
}

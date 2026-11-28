/**
 * GCP-compatible logging utilities that properly set severity levels
 */

// Bright color codes for better visibility on dark terminals
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  brightRed: '\x1b[91m',
  brightGreen: '\x1b[92m',
  brightYellow: '\x1b[93m',
  brightBlue: '\x1b[94m',
  brightMagenta: '\x1b[95m',
  brightCyan: '\x1b[96m',
  brightWhite: '\x1b[97m',
  white: '\x1b[37m',
};

const isDeployedEnv = ['production', 'staging'].includes(
  process.env.NODE_ENV || ''
);

const shouldUseColors =
  process.env.FORCE_COLOR === '1' || (!isDeployedEnv && process.stdout.isTTY);

// Service name for log filtering
const serviceName = process.env.SERVICE_NAME || 'dayloop-api';

const describeError = (error: unknown) =>
  error instanceof Error
    ? { message: error.message, stack: error.stack, name: error.name }
    : { message: String(error) };

const logger = {
  info: (message: string, ...args: unknown[]) => {
    if (isDeployedEnv) {
      console.log(
        JSON.stringify({
          severity: 'INFO',
          message,
          timestamp: new Date().toISOString(),
          'logging.googleapis.com/labels': { service: serviceName },
          ...(args.length > 0 && { data: args }),
        })
      );
    } else {
      const coloredMessage = shouldUseColors
        ? `${colors.brightCyan}${
            colors.bright
          }[${new Date().toISOString()}][INFO]${colors.reset} ${
            colors.brightCyan
          }${message}${colors.reset}`
        : `[${new Date().toISOString()}] [INFO] ${message}`;
      console.info(coloredMessage, ...args);
    }
  },

  error: (message: string, error?: unknown, ...args: unknown[]) => {
    if (isDeployedEnv) {
      console.log(
        JSON.stringify({
          severity: 'ERROR',
          message,
          timestamp: new Date().toISOString(),
          'logging.googleapis.com/labels': { service: serviceName },
          ...(error !== undefined && { error: describeError(error) }),
          ...(args.length > 0 && { data: args }),
        })
      );
    } else {
      const coloredMessage = shouldUseColors
        ? `${colors.brightRed}${
            colors.bright
          }[${new Date().toISOString()}][ERROR]${colors.reset} ${
            colors.brightRed
          }${message}${colors.reset}`
        : `[${new Date().toISOString()}] [ERROR] ${message}`;
      if (error === undefined) console.error(coloredMessage, ...args);
      else console.error(coloredMessage, error, ...args);
    }
  },

  warn: (message: string, ...args: unknown[]) => {
    if (isDeployedEnv) {
      console.log(
        JSON.stringify({
          severity: 'WARNING',
          message,
          timestamp: new Date().toISOString(),
          'logging.googleapis.com/labels': { service: serviceName },
          ...(args.length > 0 && { data: args }),
        })
      );
    } else {
      const coloredMessage = shouldUseColors
        ? `${colors.brightYellow}${
            colors.bright
          }[${new Date().toISOString()}][WARN]${colors.reset} ${
            colors.brightYellow
          }${message}${colors.reset}`
        : `[${new Date().toISOString()}] [WARN] ${message}`;
      console.warn(coloredMessage, ...args);
    }
  },

  debug: (message: string, ...args: unknown[]) => {
    if (isDeployedEnv) {
      console.log(
        JSON.stringify({
          severity: 'DEBUG',
          message,
          timestamp: new Date().toISOString(),
          'logging.googleapis.com/labels': { service: serviceName },
          ...(args.length > 0 && { data: args }),
        })
      );
    } else {
      const coloredMessage = shouldUseColors
        ? `${colors.white}${colors.bright}[${new Date().toISOString()}][DEBUG]${
            colors.reset
          } ${colors.white}${message}${colors.reset}`
        : `[${new Date().toISOString()}] [DEBUG] ${message}`;
      console.debug(coloredMessage, ...args);
    }
  },
};

export default logger;

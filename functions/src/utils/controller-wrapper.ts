import type {Request, Response} from "express";
import {z} from "zod";
import {AppError, ValidationError, sendErrorResponse, logError} from "./errors.js";

/**
 * Type for controller method that can be wrapped
 */
type ControllerMethod = (req: Request, res: Response) => Promise<void>;

/**
 * Options for the controller wrapper
 */
interface WrapperOptions {
  /** Zod schema for request body validation */
  schema?: z.ZodSchema;
  /** Context name for error logging */
  context: string;
  /** Default error message for generic errors */
  defaultErrorMessage: string;
  /** Default error code for generic errors */
  defaultErrorCode: string;
}

/**
 * Wraps a controller method with unified error handling
 * Automatically handles:
 * - Zod validation errors
 * - AppError instances
 * - Generic errors
 * - Error logging
 * - Error response sending
 */
export function withErrorHandling(
  method: ControllerMethod,
  options: WrapperOptions
): ControllerMethod {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      // Validate request body if schema is provided
      if (options.schema) {
        req.body = options.schema.parse(req.body);
      }

      // Execute the original method
      await method(req, res);
    } catch (error) {
      logError(error as Error, options.context);

      if (error instanceof z.ZodError) {
        const validationError = new ValidationError(
          error.issues.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`).join(", ")
        );
        sendErrorResponse(res, validationError);
      } else if (error instanceof AppError) {
        sendErrorResponse(res, error);
      } else {
        sendErrorResponse(res, new AppError(
          options.defaultErrorMessage,
          500,
          options.defaultErrorCode
        ));
      }
    }
  };
}

/**
 * Decorator for class methods to add error handling
 * Usage: @errorHandler({ context: "ClassName.methodName", ... })
 */
export function errorHandler(options: WrapperOptions) {
  return function (target: object, propertyName: string, descriptor: PropertyDescriptor) {
    const method = descriptor.value;
    descriptor.value = withErrorHandling(method, options);
  };
}

/**
 * Helper function to create validation wrapper options
 */
export function createValidationOptions(
  schema: z.ZodSchema | undefined,
  context: string,
  defaultErrorMessage: string,
  defaultErrorCode: string
): WrapperOptions {
  return {
    schema,
    context,
    defaultErrorMessage,
    defaultErrorCode,
  };
}

/**
 * Helper function to create simple wrapper options without validation
 */
export function createSimpleOptions(
  context: string,
  defaultErrorMessage: string,
  defaultErrorCode: string
): WrapperOptions {
  return {
    context,
    defaultErrorMessage,
    defaultErrorCode,
  };
}
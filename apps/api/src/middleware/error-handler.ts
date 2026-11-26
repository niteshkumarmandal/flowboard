import type { NextFunction, Request, Response } from "express";
import type { ApiError } from "@flowboard/shared";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  req.log.error({ err }, "unhandled error");

  const body: ApiError = {
    error: {
      code: "INTERNAL",
      message: "Something went wrong",
    },
  };
  res.status(500).json(body);
}

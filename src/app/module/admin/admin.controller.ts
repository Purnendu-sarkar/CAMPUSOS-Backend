import httpStatus from "http-status";
import type { Role, UserStatus } from "../../../generated/prisma/enums";
import type { Request } from "express";
import { AppError } from "../../errors/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { STATUS_ACTIONS } from "./admin.constants";
import * as AdminService from "./admin.service";

const actor = (req: Request) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); return req.user; };
const listUsers = catchAsync(async (req, res) => { const result = await AdminService.listUsers(req.query as never); sendResponse(res, { statusCode: 200, success: true, message: "Users fetched successfully.", data: result.data, meta: result.meta }); });
const getUserDetail = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "User fetched successfully.", data: await AdminService.getUserDetail(req.params.id as string) }));
const statusAction = (status: UserStatus) => catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: `User ${status.toLowerCase()} successfully.`, data: await AdminService.changeStatus(req.params.id as string, status, req.body.reason, actor(req)) }));
const grantRole = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Role granted successfully.", data: await AdminService.grantRole(req.params.id as string, req.body.role as Role, req.body.profile, actor(req)) }));
const revokeRole = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Role revoked successfully.", data: await AdminService.revokeRole(req.params.id as string, req.params.role as Role, actor(req)) }));
const convertToAlumni = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Student converted to alumni successfully.", data: await AdminService.convertToAlumni(req.params.id as string, req.body, actor(req)) }));
const createInvite = catchAsync(async (req, res) => sendResponse(res, { statusCode: 201, success: true, message: "Invitation created successfully.", data: await AdminService.createInvite(req.body, actor(req)) }));
const listInvites = catchAsync(async (req, res) => { const result = await AdminService.listInvites(req.query.page as unknown as number, req.query.limit as unknown as number); sendResponse(res, { statusCode: 200, success: true, message: "Invitations fetched successfully.", data: result.data, meta: result.meta }); });
const resendInvite = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Invitation recreated successfully.", data: await AdminService.resendInvite(req.params.id as string, actor(req)) }));
const listAuditLogs = catchAsync(async (req, res) => { const result = await AdminService.listAuditLogs(req.query as never); sendResponse(res, { statusCode: 200, success: true, message: "Audit logs fetched successfully.", data: result.data, meta: result.meta }); });

export const AdminController = { listUsers, getUserDetail, approve: statusAction(STATUS_ACTIONS.approve), reject: statusAction(STATUS_ACTIONS.reject), suspend: statusAction(STATUS_ACTIONS.suspend), activate: statusAction(STATUS_ACTIONS.activate), deactivate: statusAction(STATUS_ACTIONS.deactivate), grantRole, revokeRole, convertToAlumni, createInvite, listInvites, resendInvite, listAuditLogs };

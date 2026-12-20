import httpStatus from "http-status";
import type { Request } from "express";
import { AppError } from "../../errors/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import * as ClubService from "./club.service";

const actor = (req: Request) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); return req.user; };
const create = catchAsync(async (req, res) => sendResponse(res, { statusCode: 201, success: true, message: "Club request created.", data: await ClubService.createClub(actor(req).id, req.body) }));
const my = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Clubs fetched.", data: await ClubService.myClubs(actor(req).id) }));
const detail = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club fetched.", data: await ClubService.getClub(req.params.clubId as string, actor(req)) }));
const add = catchAsync(async (req, res) => sendResponse(res, { statusCode: 201, success: true, message: "Member added.", data: await ClubService.addMember(req.params.clubId as string, req.body, actor(req)) }));
const changeRole = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Member role changed.", data: await ClubService.changeMemberRole(req.params.clubId as string, req.params.userId as string, req.body.role, actor(req)) }));
const remove = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Member removed.", data: await ClubService.removeMember(req.params.clubId as string, req.params.userId as string, actor(req)) }));
const advisor = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Advisor updated.", data: await ClubService.setAdvisor(req.params.clubId as string, req.body.teacherUserId, actor(req)) }));
const approve = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club approved.", data: await ClubService.approveClub(req.params.clubId as string, actor(req), req.body.advisorUserId) }));
const reject = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club rejected.", data: await ClubService.changeClubStatus(req.params.clubId as string, "REJECTED", actor(req), req.body.reason) }));
const suspend = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club suspended.", data: await ClubService.changeClubStatus(req.params.clubId as string, "SUSPENDED", actor(req), req.body.reason) }));
export const ClubController = { create, my, detail, addMember: add, changeRole, remove, setAdvisor: advisor, approve, reject, suspend };

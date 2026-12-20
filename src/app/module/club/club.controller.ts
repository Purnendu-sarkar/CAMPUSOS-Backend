import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AppError } from "../../errors/AppError";
import { createClub, myClubs, addMember, approveClub, setAdvisor } from "./club.service";

const userId = (req: Parameters<typeof createClub>[0] extends string ? { user?: { id: string } } : never) => req.user?.id ?? (() => { throw new AppError(401, "Authentication required."); })();
const create = catchAsync(async (req, res) => sendResponse(res, { statusCode: 201, success: true, message: "Club request created.", data: await createClub(userId(req), req.body) }));
const my = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Clubs fetched.", data: await myClubs(userId(req)) }));
const add = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Member updated.", data: await addMember(req.params.clubId as string, req.body.userId, req.body.role) }));
const approve = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club approved.", data: await approveClub(req.params.clubId as string, userId(req)) }));
const advisor = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Advisor updated.", data: await setAdvisor(req.params.clubId as string, req.body.teacherUserId) }));
export const ClubController = { create, my, addMember: add, approve, setAdvisor: advisor };

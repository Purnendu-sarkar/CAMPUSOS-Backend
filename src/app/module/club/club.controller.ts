import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { createClub, myClubs, addMember, approveClub, setAdvisor } from "./club.service";

const create = catchAsync(async (req, res) => sendResponse(res, { statusCode: 201, success: true, message: "Club request created.", data: await createClub(req.user!.id, req.body) }));
const my = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Clubs fetched.", data: await myClubs(req.user!.id) }));
const add = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Member updated.", data: await addMember(req.params.clubId as string, req.body.userId, req.body.role) }));
const approve = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Club approved.", data: await approveClub(req.params.clubId as string, req.user!.id) }));
const advisor = catchAsync(async (req, res) => sendResponse(res, { statusCode: 200, success: true, message: "Advisor updated.", data: await setAdvisor(req.params.clubId as string, req.body.teacherUserId) }));
export const ClubController = { create, my, addMember: add, approve, setAdvisor: advisor };

import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from "express";
import User from "../models/User.js";
// import bcrypt from "bcryptjs";
import bcrypt from "bcrypt"
import { generateAccessToken, generateRefreshToken } from "../utils/generateToken.js";
import appError from '../middleware/appError.js';
import { loginSchema, registerSchema } from '../validator/userValidator.js';
import { LoginTicket, OAuth2Client } from 'google-auth-library';



const googleClient= new OAuth2Client(process.env.GOOGLE_CLIENT_ID) // Initialize the Google OAuth2 client
class authController{

    async register(req:Request, res: Response, next: NextFunction){
        const {name, email, password}= req.body
        // joi validation
        const {error, value} = registerSchema.validate({name, email, password})
        if(error){
            // const err= new Error(error.details[0]?.message)
            // err.statusCode= 400
            // return next(err) 

            //{---appError function is used to create a custom error object with a message and status code instead of creating Error object in all cases---}

            return next(appError(error.details[0]?.message as string, 400))
        }
        try{
            const existingUser= await User.findOne({email: value.email})
            if(existingUser){
                return next(appError("User already exists", 409))
            }
            const hashedPassword= await bcrypt.hash(value.password, 10)
            const newUser= await User.create({name: value.name, email: value.email, password: hashedPassword})
            res.status(201).json({success: true, message: "User registered successfully", data: {name: newUser.name, email: newUser.email, phone: newUser.phone, role: newUser.role}})
        }catch(err){
            next(err)
        }
    }

    async login(req:Request, res: Response, next: NextFunction){
        const {email, password}= req.body
        const {error, value}= loginSchema.validate({email, password})
        if(error){
            return next(appError(error.details[0]?.message as string, 400))
        }
        try{
            const existingUser= await User.findOne({email: value.email}).select("+password")
            if(!existingUser){
                return next(appError("Invalid email or password", 401))
            }
            const isPasswordValid= await bcrypt.compare(value.password, existingUser.password)
            if(!isPasswordValid){
                return next(appError("Invalid email or password", 401))
            }
            const accessToken= generateAccessToken(existingUser)
            const refreshToken= generateRefreshToken(existingUser)
    
            // res.cookie("refreshToken", refreshToken, {httpOnly: true, secure: true, sameSite: "none"})
    
            return res.status(200).json({
                success: true, message: "User logged in successfully", 
                user: {id: existingUser._id, name: existingUser.name, email: existingUser.email, phone: existingUser.phone, role: existingUser.role}, tokens: {accessToken, refreshToken}
            })
        }catch(err){
            next(err)
        }
    }

    async googleLogin(req:Request, res: Response, next: NextFunction){
        const {googleIdToken}= req.body
        if(!googleIdToken){
            return next(appError("Google ID is required", 400))
        }
        try{
            const ticket= await googleClient.verifyIdToken({idToken: googleIdToken, audience: process.env.GOOGLE_CLIENT_ID as string})
            const payload= ticket.getPayload()
            if(!payload || !payload.sub || !payload.email || !payload.email_verified || !payload.name){
                return next(appError("Invalid Google account", 401))
            }
            const googleId=payload.sub

            let user= await User.findOne({googleId})

            if(!user){
                user= await User.findOne({email: payload.email})
                if(user){
                    if (!user.isActive) {
                        return next(appError("Your account is deactivated", 403));
                    }
                    if(user.googleId && user.googleId !== googleId){
                        return next(appError("This email is already associated with another Google account", 409))
                    }
                    user.googleId= googleId
                    await user.save()
                }
            }

            const email= payload.email.toLowerCase().trim()
            if(!user){
                user= await User.create({name: payload.name, email: email, googleId})
            }


            const accessToken= generateAccessToken(user)
            const refreshToken= generateRefreshToken(user)
            return res.status(200).json({
                success: true, message: "User logged in successfully", 
                user: {id: user._id, name: user.name, email: user.email, phone: user.phone, role: user.role}, tokens: {accessToken, refreshToken}
            })
        }catch(err){
            next(err)
        }
    }

    async refreshToken(req:Request, res: Response, next: NextFunction){
        const {refreshToken}= req.body
        if(!refreshToken){
            return next(appError("Refresh token not found", 401))
        }
        try{
            const decoded= jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET as string) as {id: string, role: string}
            const user= await User.findById(decoded.id)
            if(!user){
                return next(appError("User not found", 404))
            }
            const accessToken= generateAccessToken(user)
            res.status(200).json({success: true, message:"access token refreshed successfully", tokens: {accessToken}})
        }catch(err){
            next(err)
        }
    }

    async logout(req:Request, res: Response, next: NextFunction){
        // res.clearCookie("refreshToken", {httpOnly: true, secure: true, sameSite: "none"})
        res.status(200).json({success: true, message: "User logged out successfully"})
    }

}

export default new authController()
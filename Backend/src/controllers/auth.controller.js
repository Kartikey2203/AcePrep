const userModel=require("../models/user.model")
const bcrypt=require("bcrypt")
const jwt=require("jsonwebtoken")
const blacklistTokenModel=require("../models/blacklist.model")
const { registerSchema, loginSchema, formatZodError } = require("../validators/schemas")

/**
 * @description register user controller
 * @route POST register a new user,except a email,username and password 
 * @access public
 */

async function registerUserController(req,res){
  try {
    // Validate input shape, email format, and password length upfront so malformed payloads fail fast with 400
    const parsed = registerSchema.safeParse(req.body || {});
    if (!parsed.success) {
        return res.status(400).json({ message: formatZodError(parsed.error) });
    }
    const { username, email, password } = parsed.data;
    const isUserExist=await userModel.findOne({
        $or:[{username},{email}]
    })

    if(isUserExist){
        return res.status(400).json({message:"User already exists"})
    }
    const hashedPassword=await bcrypt.hash(password,10)

    const user=await userModel.create({
        username,
        email,
        password:hashedPassword
    })
    
    const token=jwt.sign({id:user._id,username:user.username},
        process.env.JWT_SECRET,
        {expiresIn:"1h"})
    
    const isProduction = process.env.NODE_ENV === 'production';
    // Match cookie maxAge (1 day = 86,400,000 ms) to JWT expiresIn ("1d") so the browser does not drop valid sessions early
    res.cookie("token",token,{
        httpOnly:true,
        secure: isProduction,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000
    })

    res.status(201).json({message:"User registered successfully",
        user:{
            id:user._id,
            username:user.username,
            email:user.email
        }})
  } catch (error) {
    console.error("registerUserController error:", error);
    res.status(500).json({message:"Internal server error"})
  }
}


/**
 * @description login user controller
 * @route POST login a user,except a email,username and password 
 * @access public
 */

async function loginUserController(req,res){
  try {
    // Validate that either email or username plus password are non-empty strings (prevents object/operator injection)
    const parsed = loginSchema.safeParse(req.body || {});
    if (!parsed.success) {
        return res.status(400).json({ message: formatZodError(parsed.error) });
    }
    const { username, email, password } = parsed.data;
    const queryConditions = [];
    if (email) {
        queryConditions.push({ email: email });
        queryConditions.push({ username: email });
    }
    if (username) {
        queryConditions.push({ username: username });
        queryConditions.push({ email: username });
    }

    const user = await userModel.findOne({
        $or: queryConditions
    })
    if(!user){
        return res.status(400).json({message:"User not found"})
    }
    const isPasswordValid=await bcrypt.compare(password,user.password)
    if(!isPasswordValid){
        return res.status(400).json({message:"Invalid password"})
    }
    const token=jwt.sign({id:user._id,username:user.username},
        process.env.JWT_SECRET,
        {expiresIn:"1d"})
    
    const isProduction = process.env.NODE_ENV === 'production';
    // Match cookie maxAge (1 day = 86,400,000 ms) to JWT expiresIn ("1d") so the browser does not drop valid sessions early
    res.cookie("token",token,{
        httpOnly:true,
        secure: isProduction,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000
    })
    
    res.status(200).json({message:"User logged in successfully",
        user:{
            id:user._id,
            username:user.username,
            email:user.email
        }})
  } catch (error) {
    console.error("loginUserController error:", error);
    res.status(500).json({message:"Internal server error"})
  }
}

/**
 * @description logout user controller
 * @route GET /api/auth/logout
 * @access public
 */

async function logoutUserController(req,res){
  try {
    const token=req.cookies?.token
    if(!token){
        return res.status(401).json({message:"No token found"})
    }
    const isTokenBlacklisted=await blacklistTokenModel.findOne({token})
    if(isTokenBlacklisted){
        return res.status(401).json({message:"Token already blacklisted"})
    }
    await blacklistTokenModel.create({token})
    const isProduction = process.env.NODE_ENV === 'production';
    res.clearCookie("token", {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
    })
    res.status(200).json({message:"User logged out successfully"}) 
  } catch (error) {
    console.error("logoutUserController error:", error);
    res.status(500).json({message:"Internal server error"})
  }
}

/**
 * @description get current user controller
 * @route GET /api/auth/me
 * @access private
 */

async function getCurrentUserController(req,res){
  try {
    const user=await userModel.findById(req.user.id)
    if (!user) {
        return res.status(404).json({ message: "User not found" });
    }
    res.status(200).json({message:"User fetched successfully",user:{
            id:user._id,
            username:user.username,
            email:user.email
        }
    })
  } catch (error) {
    console.error("getCurrentUserController error:", error);
    res.status(500).json({message:"Internal server error"})
  }
}

module.exports={registerUserController,
    loginUserController,
    logoutUserController,
    getCurrentUserController
}
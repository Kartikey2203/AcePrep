const {Router}=require("express")
const authController=require("../controllers/auth.controller")
const router=Router();
const authMiddleware=require("../middlewares/auth.middleware")
const { authLimiter } = require("../middlewares/rateLimit.middleware")

/**
 * @description register user
 * @route POST /api/auth/register
 * @access public
 */

router.post("/register", authLimiter, authController.registerUserController)


/**
 * @description login user
 * @route POST /api/auth/login
 * @access public
 */

router.post("/login", authLimiter, authController.loginUserController)
 

/**
 * @description logout user
 * @route GET /api/auth/logout
 * @access public
 */

router.post("/logout",authController.logoutUserController)

/**
 * @description get current user
 * @route GET /api/auth/me
 * @access private
 */

router.get("/get-me",authMiddleware,authController.getCurrentUserController)


module.exports=router
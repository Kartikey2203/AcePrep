import React from 'react'
import { useNavigate,Link } from 'react-router';
import { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import "../auth.form.scss";


const Register = () => {

  const navigate = useNavigate();

  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [username,setUsername] = useState("");
  const [error, setError] = useState("");

  const {handleRegister,loading} = useAuth();

const handleSubmit = async (e) => {
  e.preventDefault();
  setError("");
  const success = await handleRegister(email, password, username);
  if (success) {
    navigate("/");
  } else {
    setError("Registration failed. The email or username may already be taken.");
  }
}
if(loading){
  return (<main><h1>Loading.......</h1></main>);
}

  return (
    <main>
            <div className="form-container">
              <h1>Register</h1>
              {error && <div style={{color: '#ff4d4f', marginBottom: '1rem', backgroundColor: '#fff2f0', border: '1px solid #ffccc7', padding: '10px', borderRadius: '4px'}}>{error}</div>}
         <form onSubmit={handleSubmit}>
            
                <div className="input-group">  
                  <input
                  onChange={(e)=>setUsername(e.target.value)}
                  type="text" placeholder='Enter Username ' />
                </div>
                <div className="input-group">  
                  <input
                  onChange={(e)=>setEmail(e.target.value)}
                  type="text" placeholder='Enter Email' />
                </div>
                <div className="input-group">
                  <input
                  onChange={(e)=>setPassword(e.target.value)}
                  type="password" placeholder='Password' />
                </div>
                <button type='submit' className='btn-primary'>Register</button>
              </form>

            
            <p>Already have an account? <Link to="/login">Login</Link></p>


            </div>
        </main>
  )
}

export default Register
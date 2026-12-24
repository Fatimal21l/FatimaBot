import { useState } from 'react'
import './Sidebar.css'
import { assets } from '../../assets/assets'
import { useAppContext } from '../../context/AppContext'

const Sidebar = () => {
  const [extended, setExtended] = useState(false)

  const { prevPrompts, showSaved, newChat } = useAppContext()

  return (
    <div className="sidebar">
      <div className="top">
        <img
          onClick={() => setExtended((prev) => !prev)}
          src={assets.menu_icon}
          alt="Menu"
          className="menu"
        />

        <div onClick={newChat} className="new-chat">
          <img src={assets.plus_icon} alt="Plus" />
          {extended ? <p>New Chat</p> : null}
        </div>

        {extended ? (
          <div className="recent">
            <p className="recent-title">Recent</p>

            {prevPrompts.map((item) => {
              return (
                <div onClick={() => showSaved(item)} className="recent-entry" key={item.id}>
                  <img src={assets.message_icon} alt="" />
                  <p>{item.prompt.slice(0, 18)}...</p>
                </div>
              )
            })}
          </div>
        ) : null}
      </div>

      <div className="bottom">
        <div className="bottom-item recent-entry">
          <img src={assets.question_icon} alt="Help" />
          {extended ? <p>Help</p> : null}
        </div>

        <div className="bottom-item recent-entry">
          <img src={assets.history_icon} alt="Activity" />
          {extended ? <p>Activity</p> : null}
        </div>

        <div className="bottom-item recent-entry">
          <img src={assets.setting_icon} alt="Settings" />
          {extended ? <p>Settings</p> : null}
        </div>
      </div>
    </div>
  )
}

export default Sidebar
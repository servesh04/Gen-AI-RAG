import { useState } from "react";
import Header from "./components/layout/Header.jsx";
import ChatPage from "./pages/ChatPage.jsx";
import SearchExplorerPage from "./pages/SearchExplorerPage.jsx";
import VectorExplorerPage from "./pages/VectorExplorerPage.jsx";
import AgentGraphPage from "./pages/AgentGraphPage.jsx";
import { useCategories } from "./hooks/useCategories.js";
import { useBackendStatus } from "./hooks/useBackendStatus.js";
import "./App.css";

const PAGES = {
  chat: { label: "Chat", component: ChatPage },
  search: { label: "Search Explorer", component: SearchExplorerPage },
  vectors: { label: "Vector Explorer", component: VectorExplorerPage },
  graph: { label: "Agent Graph", component: AgentGraphPage },
};

export default function App() {
  const [activePage, setActivePage] = useState("chat");
  const categoriesState = useCategories();
  const backendStatus = useBackendStatus();

  const ActivePage = PAGES[activePage].component;

  return (
    <div className="app-shell">
      <Header
        pages={PAGES}
        activePage={activePage}
        onNavigate={setActivePage}
        backendStatus={backendStatus}
      />
      <main className="app-main">
        <ActivePage categoriesState={categoriesState} backendStatus={backendStatus} />
      </main>
    </div>
  );
}

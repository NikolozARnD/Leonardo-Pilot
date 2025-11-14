# Leonardo Contributor Guide

This guide describes coding standards, workflow practices, branching models, and module responsibilities to help contributors integrate changes cleanly.

---
## 1. Development Prerequisites
- Python 3.11+
- Node 18+
- Docker (optional but recommended)
- A NetBox instance (only if modifying export subsystem)

---
## 2. Branching Model
- `main` → stable release branch
- `develop` → rolling development
- Feature work should use:
  - `feat/<feature-name>`
  - `fix/<bug-id>`
  - `chore/<task-name>`

---
## 3. Code Style Standards

### Backend (Python)
- Use **PEP8** formatting
- Async functions where possible
- Prefer `httpx.AsyncClient`
- Avoid blocking calls in async handlers
- Use Pydantic models for request validation
- **Never** swallow NetBox/MCP errors: bubble them into structured HTTPException

### Frontend (TypeScript / React)
- Functional components only
- Zustand for state
- Strong typing (`strict` mode required)
- No mutable state outside Zustand
- Use Tailwind for styling; avoid inline styles
- For canvas, follow React Flow node/edge conventions

---
## 4. Folder Responsibilities
```
backend/app/main.py       → Routers + startup
backend/app/netbox.py     → NetBox integration layer
backend/app/projects.py   → Project state manager
frontend/src/store        → Zustand store
frontend/src/components   → UI components
```

---
## 5. Commit Message Style
Follow Conventional Commits:
```
feat: add BOM syncing with canvas
fix: correct NetBox v4 cable payload
chore: update dependencies
```

---
## 6. Adding New NetBox Operations
1. Implement MCP-first call
2. Add REST fallback using nb_get/nb_post
3. Normalize error outputs
4. Add integration tests manually via curl
5. Ensure frontend receives stable field names

---
## 7. Adding New Components (Frontend)
1. Create directory under `components/`
2. Add state slice to Zustand store
3. Connect to backend via fetch()
4. Write Storybook entry (optional)

---
## 8. Testing Guidelines
- Use `curl` for NetBox endpoints
- Test both MCP and REST settings
- Validate generated JSON against schema
- Ensure frontend loads large device graphs smoothly

---
## 9. Release Steps
1. Version bump
2. Build frontend
3. Build Docker images
4. Push to registry
5. Update production stack

---
## 10. Contributor Expectations
- Write clear code
- Maintain strict typing
- Preserve backward compatibility
- Keep logs meaningful
- Document significant behavior changes in README-dev


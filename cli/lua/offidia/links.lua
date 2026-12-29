local M = {}
local api = vim.api
local ns = api.nvim_create_namespace("offidia-links")

-- Keep the query in its own input buffer so typing never edits the source note.
local function choose(buf, targets)
  local origin = api.nvim_get_current_win()
  local row, col = unpack(api.nvim_win_get_cursor(origin))
  local tick = api.nvim_buf_get_changedtick(buf)
  local input = api.nvim_create_buf(false, true)
  vim.bo[input].bufhidden = "wipe"
  vim.b[input].completion = false
  local limit = math.min(7, math.max(1, vim.o.lines - 6))
  local width = math.min(62, math.max(10, vim.o.columns - 4))
  local win = api.nvim_open_win(input, true, {
    relative = "cursor",
    row = 1,
    col = 0,
    width = width,
    height = limit + 1,
    style = "minimal",
    border = "rounded",
    title = " Link page ",
    title_pos = "left",
  })
  vim.wo[win].wrap = false
  local last, matches, index
  local function update(delta)
    local query = api.nvim_buf_get_lines(input, 0, 1, false)[1]
    if last ~= query then
      matches = query == "" and targets or vim.fn.matchfuzzy(targets, query, { key = "path" })
      last, index = query, 1
    end
    if delta and #matches > 0 then
      index = (index - 1 + delta) % #matches + 1
    end
    local first = math.max(1, index - limit + 1)
    local rows = {}
    for i = first, math.min(first + limit - 1, #matches) do
      local path = matches[i].path
      if vim.fn.strdisplaywidth(path) > width - 3 then
        path = "…" .. vim.fn.strcharpart(path, vim.fn.strchars(path) - width + 4)
      end
      rows[#rows + 1] = { { (i == index and "▸ " or "  ") .. path, i == index and "PmenuSel" or "Pmenu" } }
    end
    if #rows == 0 then
      rows[1] = { { "  No matching pages", "Comment" } }
    end
    api.nvim_buf_set_extmark(input, ns, 0, 0, { id = 1, virt_lines = rows })
    return matches[index]
  end
  local function finish(accept)
    local item = accept and update()
    if accept and not item then
      return
    end
    api.nvim_win_close(win, true)
    if not api.nvim_win_is_valid(origin) or api.nvim_win_get_buf(origin) ~= buf then
      return
    end
    api.nvim_set_current_win(origin)
    if tick ~= api.nvim_buf_get_changedtick(buf) then
      return vim.notify("Note changed while choosing a link. Try again.", vim.log.levels.WARN)
    end
    if item then
      api.nvim_buf_set_text(buf, row - 1, col, row - 1, col, { item.link })
      col = col + #item.link
    end
    api.nvim_win_set_cursor(origin, { row, col })
  end
  local function map(keys, action)
    for _, key in ipairs(type(keys) == "table" and keys or { keys }) do
      vim.keymap.set("i", key, action, { buffer = input, silent = true })
    end
  end
  map({ "<Down>", "<C-n>", "<Tab>" }, function()
    update(1)
  end)
  map({ "<Up>", "<C-p>", "<S-Tab>" }, function()
    update(-1)
  end)
  map("<CR>", function()
    finish(true)
  end)
  map({ "<Esc>", "<C-c>" }, function()
    finish(false)
  end)
  api.nvim_create_autocmd("TextChangedI", {
    buffer = input,
    callback = function()
      update()
    end,
  })
  update()
end

function M.attach(buf, command, file)
  vim.keymap.set("i", "[[", function()
    local result =
      vim.system(command, { text = true, stdin = vim.json.encode({ file = file, links = true }) }):wait()
    if result.code ~= 0 then
      return vim.notify(vim.trim(result.stderr), vim.log.levels.ERROR)
    end
    choose(buf, vim.json.decode(result.stdout))
  end, { buffer = buf, desc = "Insert Offidia page link" })
end

return M

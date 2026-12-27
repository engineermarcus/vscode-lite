export LANG=C.UTF-8 LC_ALL=C.UTF-8

# signed in with the app's GitHub login; overrides stale saved logins
if [[ -r /dev/shm/gh_token ]]; then
  export GH_TOKEN="$(</dev/shm/gh_token)"
  export GIT_CONFIG_COUNT=2
  export GIT_CONFIG_KEY_0=credential.https://github.com.helper GIT_CONFIG_VALUE_0=
  export GIT_CONFIG_KEY_1=credential.https://github.com.helper GIT_CONFIG_VALUE_1='!gh auth git-credential'
fi

HISTFILE=${WS_ROOT:-$HOME}/.vscode-lite/history; HISTSIZE=5000; SAVEHIST=5000
mkdir -p ${HISTFILE:h}
setopt AUTO_CD HIST_IGNORE_DUPS HIST_IGNORE_SPACE SHARE_HISTORY PROMPT_SUBST
autoload -Uz compinit && compinit -u -q

# folders blue and ending in /, programs green, links cyan
export LS_COLORS='di=1;34:ex=1;32:ln=1;36:*.zip=1;31:*.gz=1;31:*.apk=1;31:*.png=35:*.jpg=35:*.svg=35:*.md=33:*.json=33'
alias ls='ls --color=auto -F' grep='grep --color=auto'
alias ll='ls -alF' la='ls -A' l='ls -CF'
zstyle ':completion:*' list-colors ${(s.:.)LS_COLORS}

for p in zsh-autosuggestions zsh-syntax-highlighting; do
  [ -f "$HOME/.zsh-plugins/$p/$p.zsh" ] && source "$HOME/.zsh-plugins/$p/$p.zsh"
done

autoload -Uz vcs_info
zstyle ':vcs_info:git:*' formats '%F{white}[%F{yellow}%b%F{white}]%f'
precmd() { vcs_info; [[ -n $TERM_SID ]] && pwd >| $WS_ROOT/.vscode-lite/$TERM_SID.cwd }

_U="${GH_USER:-$(git config --get github.user 2>/dev/null)}"
_U="${_U:-Z}"

PROMPT='%B%F{white}┌──(%F{green}${_U}%F{white}@sh %F{cyan}%(3~|…/%2~|%~)%F{white})%f%b
%B%F{white}└─%b${vcs_info_msg_0_}%B%F{white}~$%f%b '

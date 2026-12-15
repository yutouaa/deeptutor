"""微信机器人（腾讯 iLink / ClawBot）。

本包只放与协议和网关有关的代码：
- ``ilink``：iLink HTTP 协议客户端（扫码、收发消息、图片解密），不保存状态；
- ``formatting``：把模型回答整理成适合微信聊天窗口的纯文字并切段。

账号绑定记录在 ``deeptutor.multi_user.wechat_bindings``，接口在 ``deeptutor/api/routers/wechat.py``。
"""

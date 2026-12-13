+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1d4
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1c0
+0x24: mov x13, x1
+0x28: ldr w15, [x1, #0xc]  ; implicit exception: dispatches to +0x1a0
+0x2c: cbz w15, #+0x178
+0x30: sub w10, w15, #1
+0x34: cmp w10, w15
+0x38: b.hs #+0x180
+0x3c: ldr x11, [x1, #0x10]
+0x40: lsr x14, x11, #0x21
+0x44: eor x11, x14, x11
+0x48: mov x3, #0x8ccd
+0x4c: movk x3, #0xed55, lsl #16
+0x50: movk x3, #0xafd7, lsl #32
+0x54: movk x3, #0xff51, lsl #48
+0x58: mul x11, x11, x3
+0x5c: lsr x14, x11, #0x21
+0x60: eor x11, x14, x11
+0x64: mov x1, #0xec53
+0x68: movk x1, #0x1a85, lsl #16
+0x6c: movk x1, #0xb9fe, lsl #32
+0x70: movk x1, #0xc4ce, lsl #48
+0x74: mul x11, x11, x1
+0x78: lsr x14, x11, #0x21
+0x7c: eor x11, x14, x11
+0x80: mov w12, #1
+0x84: mul x0, x11, x2
+0x88: cmp w10, #1
+0x8c: b.le #+0x120
+0x90: mov w11, #0x7d0
+0x94: sub w14, w15, w12
+0x98: cmp w10, w12
+0x9c: sub w16, w14, #1
+0xa0: csel w16, wzr, w16, lt
+0xa4: cmp w16, #0x7d0
+0xa8: csel w16, w11, w16, hi
+0xac: add w14, w16, w12
+0xb0: add x16, x13, w12, sxtw #3
+0xb4: ldr x17, [x16, #0x10]
+0xb8: lsr x4, x17, #0x21
+0xbc: eor x17, x4, x17
+0xc0: ldr x16, [x16, #0x18]
+0xc4: mul x17, x17, x3
+0xc8: lsr x4, x16, #0x21
+0xcc: eor x16, x4, x16
+0xd0: lsr x4, x17, #0x21
+0xd4: eor x17, x4, x17
+0xd8: mul x16, x16, x3
+0xdc: mul x17, x17, x1
+0xe0: lsr x4, x16, #0x21
+0xe4: eor x16, x4, x16
+0xe8: lsr x4, x17, #0x21
+0xec: eor x17, x4, x17
+0xf0: madd x17, x17, x2, x0
+0xf4: mul x16, x16, x1
+0xf8: lsr x0, x16, #0x21
+0xfc: eor x16, x0, x16
+0x100: add w12, w12, #2
+0x104: madd x0, x16, x2, x17
+0x108: cmp w12, w14
+0x10c: b.lt #+0xb0
+0x110: ldr x14, [x28, #0x30]  ; ImmutableOopMap {r13=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::score@40 (line 28)
+0x114: ldr wzr, [x14]  ;   {poll}
+0x118: cmp w12, w10
+0x11c: b.lt #+0x94
+0x120: cmp w12, w15
+0x124: b.ge #+0x160
+0x128: add x10, x13, w12, sxtw #3
+0x12c: ldr x10, [x10, #0x10]
+0x130: lsr x11, x10, #0x21
+0x134: eor x10, x11, x10
+0x138: mul x10, x10, x3
+0x13c: lsr x11, x10, #0x21
+0x140: eor x10, x11, x10
+0x144: mul x10, x10, x1
+0x148: lsr x11, x10, #0x21
+0x14c: eor x10, x11, x10
+0x150: add w12, w12, #1
+0x154: madd x0, x10, x2, x0
+0x158: cmp w12, w15
+0x15c: b.lt #+0x128
+0x160: ldp x29, x30, [sp, #0x20]
+0x164: add sp, sp, #0x30
+0x168: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x16c: cmp sp, x8
+0x170: b.hi #+0x1b4
+0x174: ret 
+0x178: mov x0, xzr
+0x17c: b #+0x160
+0x180: mov w1, #-0x92
+0x184: mov x29, x2
+0x188: str x13, [sp]
+0x18c: str w15, [sp, #0xc]
+0x190: bl #<outside>  ; ImmutableOopMap {[0]=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::score@17 (line 28)
    ;   {runtime_call UncommonTrapBlob}
+0x194: nop  ;   {post_call_nop}
+0x198: movk xzr, #0x28c
+0x19c: movk xzr, #0x100
+0x1a0: mov w1, #-0xa
+0x1a4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.Scoring::score@7 (line 28)
    ;   {runtime_call UncommonTrapBlob}
+0x1a8: nop  ;   {post_call_nop}
+0x1ac: movk xzr, #0x2a0
+0x1b0: movk xzr, #0x200
+0x1b4: adr x8, #+0x168  ;   {internal_word}
+0x1b8: str x8, [x28, #0x4c0]
+0x1bc: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1c0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1c4: movk x8, #0x1dd4, lsl #16
+0x1c8: movk x8, #1, lsl #32
+0x1cc: blr x8
+0x1d0: b #+0x24
+0x1d4: udf #1  ;   {entry_guard}

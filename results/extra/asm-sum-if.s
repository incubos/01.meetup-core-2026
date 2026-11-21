	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #512
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#480
	mov	x14, x1
	ldr	w10, [x1, #12]
	sub	w11, w10, #1
	mov	x0, xzr
	cbz	w10, #376
	cmp	w11, w10
	b.hs	#392
	ldr	x12, [x1, #16]
	sub	w11, w10, #7
	orr	w13, wzr, #0x1
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x12, x8
	b.lt	#8
	mov	x0, x12
	cmp	w11, #1
	b.le	#280
	mov	w12, #8000                      // =0x1f40
	b	#236
	add	x0, x0, x3
	nop
	nop
	nop
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x1, x8
	b.lt	#8
	add	x0, x0, x1
	add	w13, w13, #8
	cmp	w13, w15
	b.ge	#172
	add	x16, x14, w13, sxtw #3
	ldr	x17, [x16, #16]
	ldr	x1, [x16, #72]
	ldr	x2, [x16, #24]
	ldp	x4, x3, [x16, #56]
	ldp	x6, x5, [x16, #40]
	ldr	x16, [x16, #32]
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x17, x8
	b.lt	#8
	add	x0, x0, x17
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x2, x8
	b.lt	#8
	add	x0, x0, x2
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x16, x8
	b.lt	#8
	add	x0, x0, x16
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x6, x8
	b.lt	#8
	add	x0, x0, x6
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x5, x8
	b.lt	#8
	add	x0, x0, x5
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x4, x8
	b.lt	#8
	add	x0, x0, x4
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x3, x8
	b.ge	#-208
	b	#-196
	ldr	x15, [x28, #48]
	ldr	wzr, [x15]
	cmp	w13, w11
	b.ge	#40
	sub	w15, w10, w13
	cmp	w11, w13
	sub	w16, w15, #7
	csel	w16, wzr, w16, lt
	mov	w8, #8000                       // =0x1f40
	cmp	w16, w8
	csel	w16, w12, w16, hi
	add	w15, w16, w13
	b	#-216
	cmp	w13, w10
	b.ge	#44
	add	x11, x14, w13, sxtw #3
	ldr	x11, [x11, #16]
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x11, x8
	b.lt	#8
	add	x0, x0, x11
	add	w13, w13, #1
	cmp	w13, w10
	b.lt	#-36
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#56
	ret

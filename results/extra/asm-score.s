	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #448
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#416
	mov	x13, x1
	ldr	w15, [x1, #12]
	cbz	w15, #332
	sub	w10, w15, #1
	cmp	w10, w15
	b.hs	#328
	ldr	x11, [x1, #16]
	lsr	x14, x11, #33
	eor	x11, x14, x11
	mov	x3, #36045                      // =0x8ccd
	movk	x3, #60757, lsl #16
	movk	x3, #45015, lsl #32
	movk	x3, #65361, lsl #48
	mul	x11, x11, x3
	lsr	x14, x11, #33
	eor	x11, x14, x11
	mov	x1, #60499                      // =0xec53
	movk	x1, #6789, lsl #16
	movk	x1, #47614, lsl #32
	movk	x1, #50382, lsl #48
	mul	x11, x11, x1
	lsr	x14, x11, #33
	eor	x11, x14, x11
	orr	w12, wzr, #0x1
	mul	x0, x11, x2
	cmp	w10, #1
	b.le	#148
	mov	w11, #2000                      // =0x7d0
	sub	w14, w15, w12
	cmp	w10, w12
	sub	w16, w14, #1
	csel	w16, wzr, w16, lt
	cmp	w16, #2000
	csel	w16, w11, w16, hi
	add	w14, w16, w12
	add	x16, x13, w12, sxtw #3
	ldr	x17, [x16, #16]
	lsr	x4, x17, #33
	eor	x17, x4, x17
	ldr	x16, [x16, #24]
	mul	x17, x17, x3
	lsr	x4, x16, #33
	eor	x16, x4, x16
	lsr	x4, x17, #33
	eor	x17, x4, x17
	mul	x16, x16, x3
	mul	x17, x17, x1
	lsr	x4, x16, #33
	eor	x16, x4, x16
	lsr	x4, x17, #33
	eor	x17, x4, x17
	madd	x17, x17, x2, x0
	mul	x16, x16, x1
	lsr	x0, x16, #33
	eor	x16, x0, x16
	add	w12, w12, #2
	madd	x0, x16, x2, x17
	cmp	w12, w14
	b.lt	#-92
	ldr	x14, [x28, #48]
	ldr	wzr, [x14]
	cmp	w12, w10
	b.lt	#-136
	cmp	w12, w15
	b.ge	#60
	add	x10, x13, w12, sxtw #3
	ldr	x10, [x10, #16]
	lsr	x11, x10, #33
	eor	x10, x11, x10
	mul	x10, x10, x3
	lsr	x11, x10, #33
	eor	x10, x11, x10
	mul	x10, x10, x1
	lsr	x11, x10, #33
	eor	x10, x11, x10
	add	w12, w12, #1
	madd	x0, x10, x2, x0
	cmp	w12, w15
	b.lt	#-52
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#68
	ret
